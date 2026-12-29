import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Address, StrKey, nativeToScVal, xdr, Keypair } from '@stellar/stellar-sdk';
import { review, type Evidence } from '../src/policy.ts';
import { worthResizing } from '../src/resize.ts';
import { validate } from '../src/sponsor.ts';
import { parseAmount } from '../src/vault.ts';
import { toFeed } from '../src/prices.ts';
import { decodeEvent, parseRates } from '../src/funding.ts';

const U = 10_000_000n;
const base = (): Evidence => ({
  proposal: { id: 1n, symbol: 'BTC', current: 0n, target: U, price: toFeed(4000), rate_bps: 3000n, expires: 0n, adds_risk: true, status: 0 },
  rules: { enter_rate_bps: 500n } as Evidence['rules'],
  nav: 10_000n * U, peakSharePrice: U, sharePrice: U, weightBps: 4000,
  livePrice: toFeed(4000), referencePrice: 4001, requireReference: true, noetherRate: 3000n,
});

test('a sound proposal passes', () => assert.deepEqual(review(base()), []));

test('each hazard produces a veto', () => {
  const cases: Partial<Evidence>[] = [
    { referencePrice: 4300 },
    { referencePrice: null },
    { livePrice: toFeed(4100), referencePrice: 4100 },
    { sharePrice: (U * 9n) / 10n },
    { nav: 100n * U },
    { proposal: { ...base().proposal, rate_bps: 100n } },
    { noetherRate: null },
    { noetherRate: -43_800n },
    { noetherRate: 9000n },
  ];
  for (const change of cases) assert.ok(review({ ...base(), ...change }).length > 0, Object.keys(change).join());
});

test('a funding event from testnet is decoded', () => {
  const value = xdr.ScVal.fromXDR(
    'AAAAEAAAAAEAAAAEAAAADwAAAANCVEMAAAAACv//////////////////7HgAAAAFAAAAAAAAAAEAAAAK////////////////+zrmZA==',
    'base64',
  );
  assert.deepEqual(decodeEvent('M', '2026-12-28T21:39:06Z', value), {
    contractId: 'M', ledgerCloseTs: 1798493946, payload: { asset: 'BTC', fundingRate: '-5000' },
  });
});

test('funding events become annual rates', () => {
  const event = (asset: string, fundingRate: string, ledgerCloseTs: number, contractId = 'M') =>
    ({ contractId, ledgerCloseTs, payload: { asset, fundingRate } });
  const rates = parseRates(
    [
      event('XLM', '100', 9_000),
      event('XLM', '5000', 10_000),
      event('BTC', '-5000', 10_000),
      event('SOL', '5000', 10_000, 'someone else'),
      event('ETH', '5000', 1),
    ],
    'M',
    10_100,
  );
  assert.deepEqual(rates, new Map([['XLM', 43_800n], ['BTC', -43_800n]]));
});

test('amounts parse exactly', () => {
  assert.equal(parseAmount('12.5'), 125_000_000n);
  for (const bad of ['-1', '0', '1e5', 'abc', '1.00000001']) assert.throws(() => parseAmount(bad));
});

const vault = StrKey.encodeContract(Buffer.alloc(32, 1));
const other = StrKey.encodeContract(Buffer.alloc(32, 2));
const token = StrKey.encodeContract(Buffer.alloc(32, 3));
const allowed = { vault, accountWasmHash: 'ab'.repeat(32), tokens: [token] };
const call = (contract: string, fn: string) =>
  xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args: [nativeToScVal(1)] }),
  ).toXdr('base64');

test('the sponsor pays only for user actions on the vault', () => {
  const wallet = StrKey.encodeContract(Buffer.alloc(32, 5));
  const act = (contract: string, fn: string, from: string) =>
    xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args: [new Address(from).toScVal()] }),
    ).toXdr('base64');
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(wallet).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(vault).toScAddress(), functionName: 'deposit', args: [] }),
      ),
      subInvocations: [],
    }),
  }).toXdr('base64');
  assert.ok(validate(act(vault, 'deposit', wallet), [entry], allowed));
  assert.throws(() => validate(act(vault, 'unpause', wallet), [entry], allowed));
  assert.throws(() => validate(act(other, 'deposit', wallet), [entry], allowed));
  // No authorisation, or a classic account as the one acting.
  assert.ok(validate(act(vault, 'withdraw_early', wallet), [entry], allowed));
  for (const fn of ['deposit', 'withdraw', 'withdraw_early', 'transfer']) {
    assert.throws(() => validate(act(vault, fn, wallet), [], allowed));
    assert.throws(() => validate(act(vault, fn, Keypair.random().publicKey()), [entry], allowed));
  }
});

test('the sponsor pays for token sends only out of a smart wallet', () => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(other).toScAddress(),
        nonce: 1n,
        signatureExpirationLedger: 1,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(token).toScAddress(), functionName: 'transfer', args: [] }),
      ),
      subInvocations: [],
    }),
  }).toXdr('base64');
  const send = (contract: string, from: string, fn = 'transfer') =>
    xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: fn,
        args: [new Address(from).toScVal(), new Address(vault).toScVal(), nativeToScVal(1n, { type: 'i128' })],
      }),
    ).toXdr('base64');
  const classic = Keypair.random().publicKey();
  assert.ok(validate(send(token, other), [entry], allowed));
  assert.throws(() => validate(send(token, classic), [entry], allowed));
  assert.throws(() => validate(send(token, other), [], allowed));
  assert.throws(() => validate(send(token, other, 'approve'), [entry], allowed));
  assert.throws(() => validate(send(StrKey.encodeContract(Buffer.alloc(32, 4)), other), [entry], allowed));
});

test('the sponsor refuses to lend its own authority', () => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(vault).toScAddress(), functionName: 'deposit', args: [] }),
      ),
      subInvocations: [],
    }),
  });
  assert.throws(() => validate(call(vault, 'deposit'), [entry.toXdr('base64')], allowed), /source-account/);
});

test('the sponsor pays for confidential actions only by a smart wallet', () => {
  const private_ = StrKey.encodeContract(Buffer.alloc(32, 4));
  const rules = { ...allowed, confidential: [private_] };
  const invoke = (fn: string, account: string) =>
    xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({ contractAddress: new Address(private_).toScAddress(), functionName: fn, args: [new Address(account).toScVal()] }),
    ).toXdr('base64');
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(other).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({ contractAddress: new Address(private_).toScAddress(), functionName: 'merge', args: [] }),
      ),
      subInvocations: [],
    }),
  }).toXdr('base64');

  assert.ok(validate(invoke('confidential_transfer', other), [entry], rules));
  assert.throws(() => validate(invoke('set_spender', other), [entry], rules));
  assert.throws(() => validate(invoke('merge', Keypair.random().publicKey()), [entry], rules));
  assert.throws(() => validate(invoke('merge', other), [], rules));
  assert.throws(() => validate(invoke('merge', other), [entry], allowed));
});

test('a position is resized only when reopening would deploy much more', () => {
  const rules = { buffer_bps: 500, margin_bps: 3333, slippage_bps: 50, enter_rate_bps: 500n } as Evidence['rules'];
  // One open position holding about 41 dollars, spot and margin.
  const open = {
    symbol: 'BTC', weight_bps: 4000, units: 1n, price: 0n, spot_value: 31n * U, perp_size: 1n,
    perp_equity: 10n * U, perp_pnl: 0n, rate_bps: 1000n, target: 1n,
  };
  const state = (nav: bigint, market = open) =>
    ({ nav: nav * U, idle: 0n, supply: 0n, share_price: U, paused: false, markets: [market] });
  const reserve = 1_000n * U;
  assert.equal(worthResizing(state(300n), rules, reserve), 'BTC');
  // At 200 dollars the gain is 35, under the 40 needed.
  assert.equal(worthResizing(state(200n), rules, reserve), null);
  // At 88 dollars the 40% cap is below the smallest position, so reopening gains nothing.
  assert.equal(worthResizing(state(88n), rules, reserve), null);
  assert.equal(worthResizing(state(300n, { ...open, rate_bps: 100n }), rules, reserve), null);
  assert.equal(worthResizing(state(300n), rules, 0n), null);
  assert.equal(worthResizing({ ...state(300n), paused: true }, rules, reserve), null);
});
