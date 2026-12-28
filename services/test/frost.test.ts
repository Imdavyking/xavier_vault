import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import * as age from 'age-encryption';
import { generate, loadThresholdKey, thresholdPaths, thresholdSign, writeThresholdKey, MIN } from '../src/frost.ts';

const message = new Uint8Array(32).fill(7);
const verifies = (publicKey: Uint8Array, signature: Uint8Array) => {
  const raw = Buffer.from(publicKey);
  // Stellar's own Ed25519 check, the same scheme the contract host uses.
  const key = Keypair.fromPublicKey(encodeAccount(raw));
  return key.verify(Buffer.from(message), Buffer.from(signature));
};
const encodeAccount = (raw: Buffer) => StrKey.encodeEd25519PublicKey(raw);

test('any three of five shares sign; two do not', () => {
  const key = generate();
  for (const picked of [[0, 1, 2], [2, 3, 4], [0, 2, 4]]) {
    const shares = picked.map((i) => key.shares[i]);
    assert.ok(verifies(key.publicKey, thresholdSign({ ...key, shares }, message)));
  }
  assert.throws(() => thresholdSign({ ...key, shares: key.shares.slice(0, MIN - 1) }, message));
});

test('shares round-trip through age and need the right identity', async () => {
  const dir = `${mkdtempSync(`${tmpdir()}/frost-`)}/`;
  const identity = await age.generateIdentity();
  const publicKey = await writeThresholdKey(dir, await age.identityToRecipient(identity));
  const stored = readFileSync(thresholdPaths(dir).shares, 'utf8');
  assert.match(stored, /BEGIN AGE ENCRYPTED FILE/);
  assert.ok(!stored.includes('signingShare'));
  const key = await loadThresholdKey(dir, identity);
  assert.ok(verifies(publicKey, thresholdSign(key, message)));
  await assert.rejects(loadThresholdKey(dir, await age.generateIdentity()));
  await assert.rejects(loadThresholdKey(dir, ''), /FROST_AGE_IDENTITY/);
  await assert.rejects(writeThresholdKey(dir, await age.identityToRecipient(identity)), /already exists/);
  assert.ok(existsSync(thresholdPaths(dir).public));
});
