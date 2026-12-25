// Checks that the calls the services encode match the compiled contracts.
// Skipped until the wasm has been built.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Keypair, contract, xdr } from '@stellar/stellar-sdk';
import { addr, bool, bytes, i128, otherAsset, sourceMap, struct, sym, u32, u64 } from '../src/chain.ts';

const wasm = (name: string) => new URL(`../../target/${name}.opt.wasm`, import.meta.url);
const skip = !existsSync(wasm('vault'));
const spec = (name: string) => contract.Spec.fromWasm(readFileSync(wasm(name)));

const G = Keypair.random().publicKey();
const C = 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';
const note = Buffer.alloc(32, 1);

function same(contractName: string, fn: string, named: object, encoded: xdr.ScVal[]) {
  const expected = spec(contractName).funcArgsToScVals(fn, named);
  assert.deepEqual(encoded.map((v) => v.toXdr('base64')), expected.map((v) => v.toXdr('base64')), `${contractName}.${fn}`);
}

test('constructor arguments', { skip }, () => {
  const config = { admin: G, strategist: G, sentinel: G, usd: C, oracle: C, desk: C, perp: C };
  const rules = {
    buffer_bps: 500, margin_bps: 3333, min_margin_bps: 1500, enter_rate_bps: 500n, exit_rate_bps: 0n, drift_bps: 100,
    slippage_bps: 50, price_band_bps: 100, proposal_ttl: 900n, max_price_age: 600n, min_deposit: 1n,
  };
  same('vault', '__constructor', { config, rules }, [
    struct({
      admin: addr(G), strategist: addr(G), sentinel: addr(G), usd: addr(C), oracle: addr(C), desk: addr(C), perp: addr(C),
    }),
    struct({
      buffer_bps: u32(500), margin_bps: u32(3333), min_margin_bps: u32(1500), enter_rate_bps: i128(500n),
      exit_rate_bps: i128(0n), drift_bps: u32(100), slippage_bps: u32(50), price_band_bps: u32(100),
      proposal_ttl: u64(900), max_price_age: u64(600), min_deposit: i128(1n),
    }),
  ]);
  same('perp', '__constructor',
    { admin: G, usd: C, oracle: C, fee_bps: 5, maint_bps: 500, max_leverage: 10, max_age: 600n },
    [addr(G), addr(C), addr(C), u32(5), u32(500), u32(10), u64(600)]);
  same('spot_desk', '__constructor', { admin: G, usd: C, oracle: C, fee_bps: 5, max_age: 600n },
    [addr(G), addr(C), addr(C), u32(5), u64(600)]);
  same('price_feed', '__constructor', { publisher: G, sources: new Map([[{ tag: 'Other', values: ['XAU'] }, C]]) },
    [addr(G), sourceMap([['XAU', C]])]);
});

test('vault calls', { skip }, () => {
  same('vault', 'propose', { symbol: 'XAU', note }, [sym('XAU'), bytes(note)]);
  for (const fn of ['sign_off', 'veto', 'execute']) same('vault', fn, { id: 1n, note }, [u64(1n), bytes(note)]);
  same('vault', 'protect', { symbol: 'XAU' }, [sym('XAU')]);
  same('vault', 'pause', { caller: G }, [addr(G)]);
  same('vault', 'add_market', { symbol: 'XAU', weight_bps: 4000 }, [sym('XAU'), u32(4000)]);
  same('vault', 'deposit', { from: G, amount: 5n, min_shares: 1n }, [addr(G), i128(5n), i128(1n)]);
  same('vault', 'withdraw', { from: G, shares: 5n, min_amount: 1n }, [addr(G), i128(5n), i128(1n)]);
  same('vault', 'get_proposal', { id: 1n }, [u64(1n)]);
});

test('market calls', { skip }, () => {
  same('price_feed', 'set_price', { asset: { tag: 'Other', values: ['XAU'] }, price: 5n }, [otherAsset('XAU'), i128(5n)]);
  same('spot_desk', 'list', { symbol: 'XAU', token: C }, [sym('XAU'), addr(C)]);
  same('perp', 'add_market', { symbol: 'XAU', base_bps: 1n, slope_bps: 2n, cap_bps: 3n }, [sym('XAU'), i128(1n), i128(2n), i128(3n)]);
  same('perp', 'open', { owner: G, symbol: 'XAU', is_long: true, size: 1n, margin: 2n },
    [addr(G), sym('XAU'), bool(true), i128(1n), i128(2n)]);
  same('perp', 'close', { owner: G, symbol: 'XAU', is_long: false, size: 1n }, [addr(G), sym('XAU'), bool(false), i128(1n)]);
  same('perp', 'accrue', { symbol: 'XAU' }, [sym('XAU')]);
});
