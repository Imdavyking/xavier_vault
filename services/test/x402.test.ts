import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { test } from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import type { FacilitatorClient } from '@x402/core/server';
import { PAID_ROUTES, localFacilitator, paywall } from '../src/x402.ts';

const vault = StrKey.encodeContract(Buffer.alloc(32, 1));
const asset = StrKey.encodeContract(Buffer.alloc(32, 2));
const real = localFacilitator(Keypair.random().secret(), 'https://rpc.invalid');

/** Real capabilities, scripted verify and settle, so the gate is tested without a network. */
async function start(outcome: { valid: boolean; settles: boolean }, work: () => Promise<unknown>) {
  const calls: string[] = [];
  const facilitator: FacilitatorClient = {
    getSupported: real.getSupported,
    verify: async () => { calls.push('verify'); return { isValid: outcome.valid, invalidReason: 'bad_signature' }; },
    settle: async () => {
      calls.push('settle');
      return { success: outcome.settles, errorReason: 'no_funds', transaction: 'abc', network: 'stellar:testnet' };
    },
  };
  const gate = paywall({ facilitator, asset, payTo: vault, publicUrl: 'http://localhost' });
  const server: Server = createServer((req, res) => {
    gate(req, res, '/api/x402/report', async () => { calls.push('work'); return work(); })
      .catch(() => res.writeHead(500).end());
  });
  await new Promise<void>((r) => server.listen(0, r));
  const url = `http://localhost:${(server.address() as { port: number }).port}`;
  const unpaid = await fetch(url);
  const required = decodePaymentRequiredHeader(unpaid.headers.get('payment-required')!);
  const signature = encodePaymentSignatureHeader({
    x402Version: 2, accepted: required.accepts[0]!, payload: { transaction: 'x' },
  });
  return { server, url, unpaid, required, calls, pay: () => fetch(url, { headers: { 'payment-signature': signature } }) };
}

test('an unpaid request is told the price, the asset and who is paid', async (t) => {
  const s = await start({ valid: true, settles: true }, async () => ({}));
  t.after(() => s.server.close());
  assert.equal(s.unpaid.status, 402);
  const [offer] = s.required.accepts;
  assert.equal(offer!.amount, PAID_ROUTES['/api/x402/report'].amount);
  assert.equal(offer!.asset, asset);
  assert.equal(offer!.payTo, vault);
  assert.equal(offer!.extra.areFeesSponsored, true);
  assert.deepEqual(s.calls, []);
});

test('a settled payment releases the result', async (t) => {
  const s = await start({ valid: true, settles: true }, async () => ({ nav: 5n }));
  t.after(() => s.server.close());
  const res = await s.pay();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { nav: '5' });
  assert.ok(res.headers.get('payment-response'));
  assert.deepEqual(s.calls, ['verify', 'work', 'settle']);
});

test('nothing is released when the payment is invalid or does not settle', async (t) => {
  for (const [outcome, expected] of [
    [{ valid: false, settles: true }, ['verify']],
    [{ valid: true, settles: false }, ['verify', 'work', 'settle']],
  ] as const) {
    const s = await start(outcome, async () => ({ secret: 'report' }));
    t.after(() => s.server.close());
    const res = await s.pay();
    assert.equal(res.status, 402);
    assert.ok(!(await res.text()).includes('"secret"'));
    assert.deepEqual(s.calls, expected);
  }
});

test('a failed job is not charged', async (t) => {
  const s = await start({ valid: true, settles: true }, async () => { throw new Error('model down'); });
  t.after(() => s.server.close());
  assert.equal((await s.pay()).status, 500);
  assert.deepEqual(s.calls, ['verify', 'work']);
});
