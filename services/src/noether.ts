// Trades on Noether (testnet). The contract decides the size; this supplies a fresh signed price.
import { Address, xdr } from '@stellar/stellar-sdk';
import { bytes, i128, invoke, read, struct, sym, u64 } from './chain.ts';
import { deployments } from './config.ts';
import { loadRole } from './roles.ts';

export interface Leg { symbol: string; units: bigint; position: bigint; aside: bigint }

export const leg = (symbol: string) => read<Leg | undefined>(deployments().vault, 'noether_leg', [sym(symbol)]);

async function latestRounds(): Promise<unknown> {
  const res = await fetch('https://api.noeracle.org/v1/latest', { signal: AbortSignal.timeout(8_000) });
  return res.json();
}

/** The newest signed round for one asset in a Noeracle response. */
export function newestRound(response: unknown, symbol: string) {
  const find = (node: any): any[] => {
    if (!node || typeof node !== 'object') return [];
    if (node.tag === `${symbol}USD` && node.signature) return [node];
    return Object.values(node).flatMap(find);
  };
  const found = find(response);
  if (!found.length) throw new Error(`no signed round for ${symbol}`);
  const round = Math.max(...found.map((r) => Number(r.round_id)));
  const signed = found.filter((r) => Number(r.round_id) === round);
  return {
    asset: symbol,
    prices: signed.map((r) => String(r.price)),
    pubkeys: signed.map((r) => String(r.publisher)),
    round_id: String(round),
    sigs: signed.map((r) => String(r.signature)),
    timestamp: String(signed[0].timestamp),
  };
}

/** Signed rounds for every open market, which someone leaving early passes to the vault. */
export async function exitPrices(symbols: string[]) {
  if (!symbols.length) return [];
  const response = await latestRounds();
  return symbols.map((s) => newestRound(response, s));
}

/** The newest signed Noeracle round. Noether rejects one older than 60 seconds. */
async function attestation(symbol: string) {
  const round = newestRound(await latestRounds(), symbol);
  const list = (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);
  const raw = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
  return {
    price: BigInt(round.prices[0]!),
    value: struct({
      asset: sym(symbol),
      prices: list(round.prices.map((p) => i128(BigInt(p)))),
      pubkeys: list(round.pubkeys.map(raw)),
      round_id: u64(BigInt(round.round_id)),
      sigs: list(round.sigs.map(raw)),
      timestamp: u64(BigInt(round.timestamp)),
    }),
  };
}

/** Selling short accepts 1% under the signed price; buying back pays at most 1% over. */
const limit = (price: bigint, opening: boolean) => (price * (opening ? 99n : 101n)) / 100n;

export async function execute(id: bigint, symbol: string, opening: boolean, note: Parameters<typeof bytes>[0]) {
  const att = await attestation(symbol);
  return invoke(loadRole('strategist').signer, deployments().vault, 'execute', [
    u64(id), i128(limit(att.price, opening)), att.value, bytes(note),
  ]);
}

export async function close(symbol: string) {
  const att = await attestation(symbol);
  const role = loadRole('strategist');
  return invoke(role.signer, deployments().vault, 'close', [
    xdr.ScVal.scvAddress(Address.fromString(role.address).toScAddress()), sym(symbol), i128(limit(att.price, false)), att.value,
  ]);
}

if (process.argv[1]?.endsWith('noether.ts')) {
  if (process.argv[2] === 'close' && process.argv[3]) console.log((await close(process.argv[3])).hash);
  else console.log('usage: tsx src/noether.ts close <BTC|ETH|XLM|SOL>');
}
