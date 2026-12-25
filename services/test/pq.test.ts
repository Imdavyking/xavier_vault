import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { pqSeedFor } from '../src/config.ts';

test('PQ seeds come from MASTER_SECRET under their own label', () => {
  const master = 'test-only-master-secret-of-enough-length';
  process.env.MASTER_SECRET = master;
  delete process.env.ADMIN_PQ_SEED;
  const seed = pqSeedFor('ADMIN_PQ_SEED')!;
  assert.match(seed, /^[0-9a-f]{64}$/);
  assert.equal(seed, pqSeedFor('ADMIN_PQ_SEED'));
  assert.notEqual(seed, pqSeedFor('SENTINEL_PQ_SEED'));
  assert.notEqual(seed, createHash('sha256').update(`xavier:ADMIN_SECRET:${master}`).digest('hex'));
  process.env.ADMIN_PQ_SEED = 'ab'.repeat(32);
  assert.equal(pqSeedFor('ADMIN_PQ_SEED'), 'ab'.repeat(32));
});
