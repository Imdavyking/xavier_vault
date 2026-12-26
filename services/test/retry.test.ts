import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryMissing } from '../src/chain.ts';

const missing = () => new Error('HostError: Error(Storage, MissingValue)');

test('waits for a lagging RPC node', async () => {
  let calls = 0;
  const value = await retryMissing(async () => {
    if (++calls < 3) throw missing();
    return 'ok';
  }, 6, 0);
  assert.equal(value, 'ok');
  assert.equal(calls, 3);
});

test('gives up, and does not retry other errors', async () => {
  let calls = 0;
  await assert.rejects(retryMissing(async () => { calls++; throw missing(); }, 4, 0), /MissingValue/);
  assert.equal(calls, 4);
  calls = 0;
  await assert.rejects(retryMissing(async () => { calls++; throw new Error('Error(Auth, InvalidAction)'); }, 4, 0), /Auth/);
  assert.equal(calls, 1);
});
