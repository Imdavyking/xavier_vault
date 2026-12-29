// Checks that the calls the services encode match the compiled contracts.
// Skipped until the wasm has been built.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Keypair, contract, xdr } from '@stellar/stellar-sdk';
import { addr, bytes, i128, str, struct, sym, u32, u64 } from '../src/chain.ts';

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
  const config = { admin: G, strategist: G, sentinel: G, publisher: G, usd: C, oracle: C, desk: C, router: C, reserve: C };
  const rules = {
    buffer_bps: 500, margin_bps: 3333, min_margin_bps: 1500, enter_rate_bps: 500n, exit_rate_bps: 0n,
    slippage_bps: 50, price_band_bps: 100, proposal_ttl: 900n, max_price_age: 600n, min_deposit: 1n,
  };
  same('vault', '__constructor', { config, rules }, [
    struct({
      admin: addr(G), strategist: addr(G), sentinel: addr(G), publisher: addr(G), usd: addr(C), oracle: addr(C), desk: addr(C), router: addr(C), reserve: addr(C),
    }),
    struct({
      buffer_bps: u32(500), margin_bps: u32(3333), min_margin_bps: u32(1500), enter_rate_bps: i128(500n),
      exit_rate_bps: i128(0n), slippage_bps: u32(50), price_band_bps: u32(100),
      proposal_ttl: u64(900), max_price_age: u64(600), min_deposit: i128(1n),
    }),
  ]);
  same('spot_desk', '__constructor', { admin: G, usd: C, oracle: C, fee_bps: 5, max_age: 600n },
    [addr(G), addr(C), addr(C), u32(5), u64(600)]);
  const feed = {
    reflector: C, redstone: C, feeds: new Map([['BTC', 'BTC']]),
    reflector_max_age: 900n, redstone_max_age: 93600n, max_gap_bps: 200,
    chainlink: C, chainlink_feeds: new Map([['BTC', note]]), chainlink_max_age: 93600n,
  };
  same('price_feed', '__constructor', { config: feed }, [struct({
    reflector: addr(C), redstone: addr(C), feeds: struct({ BTC: str('BTC') }),
    reflector_max_age: u64(900), redstone_max_age: u64(93600), max_gap_bps: u32(200),
    chainlink: addr(C), chainlink_feeds: struct({ BTC: bytes(note) }), chainlink_max_age: u64(93600),
  })]);
});

test('vault calls', { skip }, () => {
  same('vault', 'propose', { symbol: 'BTC', note }, [sym('BTC'), bytes(note)]);
  for (const fn of ['sign_off', 'veto']) same('vault', fn, { id: 1n, note }, [u64(1n), bytes(note)]);
  same('vault', 'set_funding', { symbol: 'BTC', rate_bps: 5n }, [sym('BTC'), i128(5n)]);
  same('vault', 'noether_leg', { symbol: 'BTC' }, [sym('BTC')]);
  same('vault', 'protect', { symbol: 'BTC' }, [sym('BTC')]);
  same('vault', 'pause', { caller: G }, [addr(G)]);
  same('vault', 'add_market', { symbol: 'BTC', weight_bps: 4000 }, [sym('BTC'), u32(4000)]);
  same('vault', 'deposit', { from: G, amount: 5n, min_shares: 1n }, [addr(G), i128(5n), i128(1n)]);
  same('vault', 'withdraw', { from: G, shares: 5n, min_amount: 1n }, [addr(G), i128(5n), i128(1n)]);
  const round = { asset: 'BTC', prices: [5n], pubkeys: [note], round_id: 1n, sigs: [Buffer.alloc(64, 2)], timestamp: 3n };
  assert.equal(
    spec('vault').funcArgsToScVals('withdraw_early', { from: G, shares: 5n, min_amount: 1n, atts: [round] }).length, 4);
  same('vault', 'get_proposal', { id: 1n }, [u64(1n)]);
});

test('market calls', { skip }, () => {
  same('spot_desk', 'list', { symbol: 'BTC', token: C }, [sym('BTC'), addr(C)]);
});
