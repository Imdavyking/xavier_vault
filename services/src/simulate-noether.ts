// Read-only: can a contract (C...) address be the trader on Noether's router?
// It only calls simulateTransaction. Nothing is signed or submitted.
import { Account, Address, contract, Contract, Keypair, rpc, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';

const rpcUrl = 'https://soroban-testnet.stellar.org';
const passphrase = 'Test SDF Network ; September 2015';
const API = 'https://noether-api.proudmeadow-533cf0d8.germanywestcentral.azurecontainerapps.io/v1';
const ROUTER = process.env.ROUTER ?? 'CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG';
const USDC = 'CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4';
// The stand-in trader must not be part of the trade itself: the market and the liquidity vault move funds.
const EXCLUDE = [
  'CBHHWFAYLB3SXJCE232DC6WNSK74IBEOROAGCI2AFBA2H5NQOH2KYKNN',
  'CBSWA5P75NGV2LP5KOY7A7LOAX2CENI5OYBSJ5IVLHENKQJF2I3ZBSYE',
];
// Feeds to try in order. The stand-in trader may already hold a position in one of them.
const TAGS = (process.env.TAGS ?? 'ETHUSD,SOLUSD,XLMUSD,BTCUSD').split(',');

const json = async (url: string) => (await fetch(url)).json();

/** Every object in the response that carries this tag and a signature. */
function rounds(node: any, TAG: string): any[] {
  if (!node || typeof node !== 'object') return [];
  if (node.tag === TAG && node.signature) return [node];
  return Object.values(node).flatMap((child) => rounds(child, TAG));
}

/** Some other contract that already holds at least 10 Noether USDC, found from recent token events. */
async function findTrader(server: rpc.Server): Promise<string> {
  if (process.env.TRADER) return process.env.TRADER;
  const { sequence } = await server.getLatestLedger();
  const seen = new Set<string>();
  let page = await server.getEvents({ startLedger: sequence - 100_000, filters: [{ type: 'contract', contractIds: [USDC] }], limit: 1000 });
  for (let i = 0; i < 40; i++) {
    for (const event of page.events) {
      for (const topic of event.topic) {
        const value = scValToNative(topic);
        if (typeof value === 'string' && /^C[A-Z2-7]{55}$/.test(value) && !EXCLUDE.includes(value)) seen.add(value);
      }
    }
    const next = await server.getEvents({ cursor: page.cursor, filters: [{ type: 'contract', contractIds: [USDC] }], limit: 1000 });
    if (next.cursor === page.cursor) break;
    page = next;
  }
  console.log('contracts seen in USDC events:', seen.size);
  for (const address of seen) {
    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: '100', networkPassphrase: passphrase })
      .addOperation(new Contract(USDC).call('balance', Address.fromString(address).toScVal()))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationError(sim) && scValToNative(sim.result!.retval) >= 100_000_000n) return address;
  }
  throw new Error('No other contract holding 10 USDC was found. Set TRADER=C...');
}

async function main() {
  console.log('live addresses (compare the router):', JSON.stringify(await json(`${API}/health`)));
  const server = new rpc.Server(rpcUrl);
  const { spec } = await contract.Client.from({ contractId: ROUTER, rpcUrl, networkPassphrase: passphrase });

  const trader = await findTrader(server);
  console.log('stand-in trader:', trader);
  for (const TAG of TAGS) {
  // Fetched per asset, because the router rejects a round older than 60 seconds.
  const latest = await json('https://api.noeracle.org/v1/latest');
  const found = rounds(latest, TAG);
  if (!found.length) {
    console.log(`No signed ${TAG} round.`);
    continue;
  }
  const round = Math.max(...found.map((r) => Number(r.round_id)));
  const signed = found.filter((r) => Number(r.round_id) === round);
  console.log('round used:', JSON.stringify(signed));

  // The router takes the short symbol (BTC, not BTCUSD).
  for (const asset of [TAG.replace(/USD$/, '')]) {
    const price = BigInt(signed[0].price);
    const args = spec.funcArgsToScVals('open_with_price', {
      trader,
      collateral: 100_000_000n, // 10 USDC
      leverage: 3,
      direction: 1, // Short
      acceptable_price: (price * 99n) / 100n,
      att: {
        asset,
        prices: signed.map((r) => BigInt(r.price)),
        pubkeys: signed.map((r) => Buffer.from(r.publisher, 'hex')),
        round_id: BigInt(round),
        sigs: signed.map((r) => Buffer.from(r.signature, 'hex')),
        timestamp: BigInt(signed[0].timestamp),
      },
    });
    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: '100', networkPassphrase: passphrase })
      .addOperation(new Contract(ROUTER).call('open_with_price', ...args))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    console.log(`\n=== asset symbol ${asset} ===`);
    if (rpc.Api.isSimulationError(sim)) {
      console.log('FAILED:', sim.error.slice(0, 3000));
      console.log('router error names:', spec.errorCases().map((c) => `${c.value}=${c.name.toString()}`).join(' '));
      // Raw diagnostic events show which contract raised the error.
      for (const e of sim.events) console.log('EVENT', e.toXDR('base64'));
      continue;
    }
    console.log('SUCCEEDED. Position:', scValToNative(sim.result!.retval));
    console.log('Minimum resource fee (stroops):', sim.minResourceFee);
    console.log('Auth the trader must give (the vault has to pre-authorise the nested calls):');
    for (const entry of sim.result!.auth) console.log(JSON.stringify(tree(entry.rootInvocation), null, 2));
    return;
  }
  }
}

function tree(inv: xdr.SorobanAuthorizedInvocation): unknown {
  if (inv.function.type !== 'sorobanAuthorizedFunctionTypeContractFn') return inv.function.type;
  const fn = inv.function.contractFn;
  return {
    contract: Address.fromScAddress(fn.contractAddress).toString(),
    fn: fn.functionName.toString(),
    calls: inv.subInvocations.map(tree),
  };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
