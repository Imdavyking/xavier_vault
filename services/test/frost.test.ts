import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import * as age from 'age-encryption';
import { generate, loadThresholdKey, thresholdPaths, thresholdSign, thresholdSigner, writeThresholdKeys, MIN } from '../src/frost.ts';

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

test('admin and agents have separate keys, each opened only by its own identity', async () => {
  const dir = `${mkdtempSync(`${tmpdir()}/frost-`)}/`;
  const admin = await age.generateIdentity();
  const agents = await age.generateIdentity();
  const recipients = { admin: await age.identityToRecipient(admin), agents: await age.identityToRecipient(agents) };
  await assert.rejects(writeThresholdKeys(dir, { admin: recipients.admin, agents: recipients.admin }), /different/);
  const publicKeys = await writeThresholdKeys(dir, recipients);
  assert.notDeepEqual(publicKeys.admin, publicKeys.agents);

  const stored = readFileSync(thresholdPaths(dir, 'agents').shares, 'utf8');
  assert.match(stored, /BEGIN AGE ENCRYPTED FILE/);
  assert.ok(!stored.includes('signingShare'));

  const key = await loadThresholdKey(dir, 'agents', agents);
  assert.ok(verifies(publicKeys.agents, thresholdSign(key, message)));
  // The server's identity must not open the admin shares.
  await assert.rejects(loadThresholdKey(dir, 'admin', agents));
  await assert.rejects(writeThresholdKeys(dir, recipients), /already exists/);

  const expected = Buffer.from(publicKeys.agents).toString('hex');
  delete process.env.FROST_AGENTS_AGE_IDENTITY;
  assert.throws(() => thresholdSigner(dir, 'agents', expected), /FROST_AGENTS_AGE_IDENTITY/);
  process.env.FROST_AGENTS_AGE_IDENTITY = agents;
  assert.throws(() => thresholdSigner(dir, 'agents', 'ab'.repeat(32)), /does not match/);
  assert.ok(verifies(publicKeys.agents, await thresholdSigner(dir, 'agents', expected)(message)));
  delete process.env.FROST_AGENTS_AGE_IDENTITY;
});

test('long passwords work in place of age keys, short ones are refused', async () => {
  const dir = `${mkdtempSync(`${tmpdir()}/frost-`)}/`;
  const passwords = { admin: 'a'.repeat(20) + 'Q7!kfj29dLmZ', agents: 'b'.repeat(20) + 'x9#PqR44tVwY' };
  await assert.rejects(writeThresholdKeys(dir, { ...passwords, agents: 'too-short' }), /at least 32/);
  const publicKeys = await writeThresholdKeys(dir, passwords);
  const key = await loadThresholdKey(dir, 'agents', passwords.agents);
  assert.ok(verifies(publicKeys.agents, thresholdSign(key, message)));
  await assert.rejects(loadThresholdKey(dir, 'admin', passwords.agents));
});
