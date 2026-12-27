// The short leg on Noether (testnet). The contract decides the size; this only supplies a fresh price.
import { Address, xdr } from '@stellar/stellar-sdk';
import { bytes, i128, invoke, read, struct, sym, u64 } from './chain.ts';
import { deployments } from './config.ts';
import { loadRole } from './roles.ts';

export interface Leg { symbol: string; units: bigint; position: bigint; aside: bigint }

export const leg = () => read<Leg | undefined>(deployments().vault, 'noether_leg');

/** The newest signed Noeracle round. Noether rejects one older than 60 seconds. */
async function attestation(symbol: string) {
  const res = await fetch('https://api.noeracle.org/v1/latest', { signal: AbortSignal.timeout(8_000) });
  const find = (node: any): any[] => {
    if (!node || typeof node !== 'object') return [];
    if (node.tag === `${symbol}USD` && node.signature) return [node];
    return Object.values(node).flatMap(find);
  };
  const found = find(await res.json());
  if (!found.length) throw new Error(`no signed round for ${symbol}`);
  const round = Math.max(...found.map((r) => Number(r.round_id)));
  const signed = found.filter((r) => Number(r.round_id) === round);
  const list = (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);
  const raw = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
  return {
    price: BigInt(signed[0].price),
    value: struct({
      asset: sym(symbol),
      prices: list(signed.map((r) => i128(BigInt(r.price)))),
      pubkeys: list(signed.map((r) => raw(r.publisher))),
      round_id: u64(BigInt(round)),
      sigs: list(signed.map((r) => raw(r.signature))),
      timestamp: u64(BigInt(signed[0].timestamp)),
    }),
  };
}

export async function open(id: bigint, symbol: string, note: Parameters<typeof bytes>[0]) {
  const att = await attestation(symbol);
  // Selling short: accept no less than 1% under the signed price.
  return invoke(loadRole('strategist').signer, deployments().vault, 'open_noether', [
    u64(id), i128((att.price * 99n) / 100n), att.value, bytes(note),
  ]);
}

export async function close() {
  const current = await leg();
  if (!current) throw new Error('no Noether short is open');
  const att = await attestation(current.symbol);
  const role = loadRole('strategist');
  // Buying back: pay no more than 1% over the signed price.
  return invoke(role.signer, deployments().vault, 'close_noether', [
    xdr.ScVal.scvAddress(Address.fromString(role.address).toScAddress()), i128((att.price * 101n) / 100n), att.value,
  ]);
}

if (process.argv[1]?.endsWith('noether.ts')) {
  if (process.argv[2] === 'close') console.log((await close()).hash);
  else console.log('usage: tsx src/noether.ts close', await leg());
}
