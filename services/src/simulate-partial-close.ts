// Read-only: what does closing part of a short on Noether actually do?
// Everything goes through simulateTransaction. Nothing is signed or submitted, and no
// key is needed. It borrows open shorts that already exist on testnet, whoever owns them.
import { pathToFileURL } from 'node:url';
import {
  Account, Address, contract, Contract, Keypair, rpc, scValToNative, TransactionBuilder, xdr,
} from '@stellar/stellar-sdk';

const rpcUrl = process.env.RPC_URL ?? 'https://soroban-testnet.stellar.org';
const passphrase = 'Test SDF Network ; September 2015';
const ROUTER = process.env.ROUTER ?? 'CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG';
const USDC = 'CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4';
const SYMBOLS = ['BTC', 'ETH', 'XLM', 'SOL'];
/** Shares of the position to close, in basis points. 10000 goes through the same partial call. */
const SLICES = [1n, 100n, 1_000n, 5_000n, 9_000n, 9_900n, 10_000n];
const SCAN = Number(process.env.SCAN ?? 3_000);
/** A position id the router handed out in an earlier simulation (2026-12-27). */
const ID_HINT = 22_792n;

export interface Position {
  id: bigint;
  asset: string;
  direction: number;
  margin_mode: number;
  collateral: bigint;
  size: bigint;
  entry_price: bigint;
  trader: string;
}

const server = new rpc.Server(rpcUrl);
const source = Keypair.random().publicKey();

export const show = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v));

/** 7-decimal token units as a decimal string. */
export function units(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${abs / 10_000_000n}.${(abs % 10_000_000n).toString().padStart(7, '0')}`;
}

async function simulate(contractId: string, method: string, args: xdr.ScVal[]) {
  const tx = new TransactionBuilder(new Account(source, '0'), { fee: '100', networkPassphrase: passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  return server.simulateTransaction(tx);
}

async function read<T>(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<T> {
  const sim = await simulate(contractId, method, args);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method}: ${sim.error.slice(0, 300)}`);
  return scValToNative(sim.result!.retval) as T;
}

const u64 = (v: bigint) => xdr.ScVal.scvU64(v);

/** The market's position counter, read from its instance storage. */
export function counterFrom(instance: xdr.ScContractInstance): bigint | undefined {
  for (const entry of instance.storage ?? []) {
    const key = scValToNative(entry.key);
    if (Array.isArray(key) && key[0] === 'PositionCounter') return BigInt(scValToNative(entry.val));
  }
  return undefined;
}

async function latestPositionId(market: string): Promise<bigint> {
  if (process.env.LAST_ID) return BigInt(process.env.LAST_ID);
  const counter = counterFrom(await server.getContractInstance(market));
  if (counter !== undefined) return counter;
  const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('PositionCounter')]);
  const stored = await server.getContractData(market, key).then((entry) => {
    const data = entry.val;
    return data.type === 'contractData' ? BigInt(scValToNative(data.contractData.val)) : undefined;
  }, () => undefined);
  if (stored !== undefined) return stored;
  // Not readable: start above the newest id seen and walk down.
  console.log('position counter not found, scanning down from', (ID_HINT + 1_000n).toString());
  return ID_HINT + 1_000n;
}

/** One open isolated short per asset, newest first, preferring ones large enough to slice. */
async function findShorts(market: string): Promise<Position[]> {
  const last = await latestPositionId(market);
  console.log('latest position id:', last.toString());
  const found = new Map<string, Position>();
  const floor = last > BigInt(SCAN) ? last - BigInt(SCAN) : 0n;
  for (let top = last; top > floor && found.size < SYMBOLS.length; top -= 20n) {
    const ids = Array.from({ length: 20 }, (_, i) => top - BigInt(i)).filter((id) => id > floor);
    const batch = await Promise.all(ids.map((id) =>
      read<Position | undefined>(market, 'get_position', [u64(id)]).catch(() => undefined)));
    for (const p of batch) {
      if (!p || p.direction !== 1 || p.margin_mode !== 0 || !SYMBOLS.includes(p.asset)) continue;
      const held = found.get(p.asset);
      // 100 USDC of notional leaves room above any minimum.
      if (!held || (held.size < 1_000_000_000n && p.size > held.size)) found.set(p.asset, p);
    }
  }
  return [...found.values()];
}

function rounds(node: any, tag: string): any[] {
  if (!node || typeof node !== 'object') return [];
  if (node.tag === tag && node.signature) return [node];
  return Object.values(node).flatMap((child) => rounds(child, tag));
}

/** Fetched just before each call: the router rejects a round older than 60 seconds. */
async function attestation(symbol: string) {
  const res = await fetch('https://api.noeracle.org/v1/latest', { signal: AbortSignal.timeout(8_000) });
  const found = rounds(await res.json(), `${symbol}USD`);
  if (!found.length) throw new Error(`no signed round for ${symbol}`);
  const round = Math.max(...found.map((r) => Number(r.round_id)));
  const signed = found.filter((r) => Number(r.round_id) === round);
  return {
    price: BigInt(signed[0].price),
    att: {
      asset: symbol,
      prices: signed.map((r) => BigInt(r.price)),
      pubkeys: signed.map((r) => Buffer.from(r.publisher, 'hex')),
      round_id: BigInt(round),
      sigs: signed.map((r) => Buffer.from(r.signature, 'hex')),
      timestamp: BigInt(signed[0].timestamp),
    },
  };
}

export interface Transfer { from: string; to: string; amount: bigint }

/** Successful USDC transfers in a simulation's events. */
export function transfers(events: xdr.DiagnosticEvent[], token: string): Transfer[] {
  return events.flatMap((e) => {
    const { contractId, body } = e.event;
    if (!e.inSuccessfulContractCall || !contractId || body.type !== 'v0') return [];
    if (Address.fromScAddress(xdr.ScAddress.scAddressTypeContract(contractId)).toString() !== token) return [];
    const [name, from, to] = body.v0.topics.map((t) => scValToNative(t));
    if (name !== 'transfer') return [];
    const data = scValToNative(body.v0.data);
    // SEP-41 allows a bare amount or a map carrying a muxed id.
    const amount = typeof data === 'bigint' ? data : BigInt(data.amount);
    return [{ from: String(from), to: String(to), amount }];
  });
}

/** What the simulated call would leave the position as. Null means removed. */
function positionAfter(changes: rpc.Api.LedgerEntryChange[] | undefined, id: bigint): unknown {
  for (const change of changes ?? []) {
    if (change.key.type !== 'contractData') continue;
    const key = scValToNative(change.key.contractData.key);
    if (!Array.isArray(key) || key[0] !== 'Position' || BigInt(key[1]) !== id) continue;
    const data = change.after?.data;
    return data?.type === 'contractData' ? scValToNative(data.contractData.val) : null;
  }
  return 'unchanged';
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

async function main() {
  const { spec } = await contract.Client.from({ contractId: ROUTER, rpcUrl, networkPassphrase: passphrase });
  const market = await read<string>(ROUTER, 'get_market');
  console.log('market:', market);
  const errors = spec.errorCases().map((c) => `${c.value}=${c.name.toString()}`).join(' ');

  const shorts = await findShorts(market);
  if (!shorts.length) throw new Error(`No open short in the last ${SCAN} ids. Raise SCAN.`);

  let succeeded = 0;
  for (const p of shorts) {
    const equity = await read<bigint>(market, 'get_position_equity', [u64(p.id)]);
    console.log(`\n######## ${p.asset} position ${p.id} ########`);
    console.log(`trader ${p.trader}`);
    console.log(`size ${units(p.size)}  collateral ${units(p.collateral)}  equity ${units(equity)}  entry ${p.entry_price}`);
    let showAuth = true;

    // The full close is the baseline the slices are compared with.
    for (const slice of [null, ...SLICES]) {
      const closeSize = slice === null ? p.size : (p.size * slice) / 10_000n;
      const label = slice === null ? 'full close_with_price' : `partial ${Number(slice) / 100}%`;
      const { price, att } = await attestation(p.asset);
      const method = slice === null ? 'close_with_price' : 'close_partial_with_price';
      const args = spec.funcArgsToScVals(method, slice === null
        ? { trader: p.trader, position_id: p.id, acceptable_price: (price * 101n) / 100n, att }
        : { trader: p.trader, position_id: p.id, close_size: closeSize, att });
      const sim = await simulate(ROUTER, method, args);

      console.log(`\n--- ${label} (close_size ${units(closeSize)}, price ${price}) ---`);
      if (rpc.Api.isSimulationError(sim)) {
        console.log('FAILED:', sim.error.split('\n').slice(0, 6).join('\n'));
        console.log('router errors:', errors);
        continue;
      }
      succeeded++;
      console.log('returned:', units(BigInt(scValToNative(sim.result!.retval))));
      let toTrader = 0n;
      for (const t of transfers(sim.events, USDC)) {
        console.log(`USDC ${units(t.amount)}  ${t.from} -> ${t.to}`);
        if (t.to === p.trader) toTrader += t.amount;
        if (t.from === p.trader) toTrader -= t.amount;
      }
      console.log('net USDC to trader:', units(toTrader));
      console.log('position after:', show(positionAfter(sim.stateChanges, p.id)));
      const res = sim.transactionData.build().resources;
      console.log('resources:', show({
        instructions: res.instructions, diskReadBytes: res.diskReadBytes, writeBytes: res.writeBytes,
        readOnly: res.footprint.readOnly.length, readWrite: res.footprint.readWrite.length,
        fee: sim.minResourceFee,
      }));
      if (showAuth && slice !== null) {
        showAuth = false;
        for (const entry of sim.result!.auth) console.log('auth:', show(tree(entry.rootInvocation)));
      }
    }
  }
  if (!succeeded) throw new Error('No simulation succeeded.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
