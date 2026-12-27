// Read-only: can a contract (C...) address be the trader on Noether's router?
// It only calls simulateTransaction. Nothing is signed or submitted.
import { Account, Address, contract, Contract, Keypair, rpc, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';

const rpcUrl = 'https://soroban-testnet.stellar.org';
const passphrase = 'Test SDF Network ; September 2015';
const API = 'https://noether-api.proudmeadow-533cf0d8.germanywestcentral.azurecontainerapps.io/v1';
const ROUTER = process.env.ROUTER ?? 'CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG';
// The liquidity vault stands in as trader: a contract that already holds Noether USDC.
const TRADER = process.env.TRADER ?? 'CBSWA5P75NGV2LP5KOY7A7LOAX2CENI5OYBSJ5IVLHENKQJF2I3ZBSYE';
const TAG = process.env.TAG ?? 'BTCUSD';

const json = async (url: string) => (await fetch(url)).json();

/** Every object in the response that carries this tag and a signature. */
function rounds(node: any): any[] {
  if (!node || typeof node !== 'object') return [];
  if (node.tag === TAG && node.signature) return [node];
  return Object.values(node).flatMap(rounds);
}

async function main() {
  console.log('live addresses (compare the router):', JSON.stringify(await json(`${API}/health`)));
  const server = new rpc.Server(rpcUrl);
  const { spec } = await contract.Client.from({ contractId: ROUTER, rpcUrl, networkPassphrase: passphrase });

  const latest = await json('https://api.noeracle.org/v1/latest');
  const found = rounds(latest);
  if (!found.length) throw new Error(`No signed ${TAG} round. Response: ${JSON.stringify(latest).slice(0, 2000)}`);
  const round = Math.max(...found.map((r) => Number(r.round_id)));
  const signed = found.filter((r) => Number(r.round_id) === round);
  console.log('round used:', JSON.stringify(signed));

  // The symbol the router expects is not documented, so try both forms.
  for (const asset of [TAG.replace(/USD$/, ''), TAG]) {
    const price = BigInt(signed[0].price);
    const args = spec.funcArgsToScVals('open_with_price', {
      trader: TRADER,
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
