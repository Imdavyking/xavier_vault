import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { forwarderHookData } from '../../web/src/cctp-encoding.ts';
import { checkMessage } from '../src/cctp.ts';
import { CCTP } from '../src/config.ts';

const forwarder = Buffer.from(StrKey.decodeContract(CCTP.forwarder));

function message({ source = 6, destination = CCTP.stellarDomain, caller = forwarder, mint = forwarder } = {}) {
  const m = Buffer.alloc(376 + 88);
  m.writeUInt32BE(source, 4);
  m.writeUInt32BE(destination, 8);
  caller.copy(m, 108);
  mint.copy(m, 184);
  return m;
}

test('hook data carries the recipient the way the forwarder reads it', () => {
  const wallet = StrKey.encodeContract(Buffer.alloc(32, 7));
  const data = Buffer.from(forwarderHookData(wallet).slice(2), 'hex');
  assert.equal(data.length, 88);
  assert.ok(data.subarray(0, 28).every((b) => b === 0));
  assert.equal(data.readUInt32BE(28), 56);
  assert.equal(data.subarray(32).toString(), wallet);
  assert.throws(() => forwarderHookData('0xabc'));
});

test('only transfers through the Stellar forwarder are relayed', () => {
  checkMessage(message(), 6);
  const other = Buffer.alloc(32, 1);
  assert.throws(() => checkMessage(message({ destination: 3 }), 6));
  assert.throws(() => checkMessage(message({ source: 0 }), 6));
  assert.throws(() => checkMessage(message({ caller: other }), 6));
  assert.throws(() => checkMessage(message({ mint: other }), 6));
  assert.throws(() => checkMessage(Buffer.alloc(20), 6));
});
