// FROST(Ed25519) 3-of-5 threshold keys: the third signature on the role accounts.
// Each key comes from distributed key generation, never from MASTER_SECRET, and is never
// assembled. Its five shares are stored together, encrypted with age. The admin has its
// own key, so the identity the server needs for the agents cannot sign as admin.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ed25519_FROST as frost } from '@noble/curves/ed25519.js';
import * as age from 'age-encryption';
import type { RoleName } from './pq.ts';

export const MIN = 3;
export const MAX = 5;

export interface ThresholdKey {
  publicKey: Uint8Array;
  public: ReturnType<typeof frost.trustedDealer>['public'];
  shares: ReturnType<typeof frost.trustedDealer>['secretShares'][string][];
}

/** Runs all five DKG participants in this process. */
export function generate(): ThresholdKey {
  const signers = { min: MIN, max: MAX };
  const ids = Array.from({ length: MAX }, (_, i) => frost.Identifier.fromNumber(i + 1));
  const first = ids.map((id) => frost.DKG.round1(id, signers));
  const others = (i: number) => first.filter((_, j) => j !== i).map((p) => p.public);
  const second = first.map((p, i) => frost.DKG.round2(p.secret, others(i)));
  const keys = first.map((p, i) =>
    frost.DKG.round3(p.secret, others(i), second.filter((_, j) => j !== i).map((packages) => packages[ids[i]])),
  );
  first.forEach((p) => frost.DKG.clean(p.secret));
  return { publicKey: keys[0].public.commitments[0], public: keys[0].public, shares: keys.map((k) => k.secret) };
}

/** Signs with the first three shares. The result is an ordinary Ed25519 signature. */
export function thresholdSign(key: ThresholdKey, message: Uint8Array): Uint8Array {
  const signing = key.shares.slice(0, MIN).map((share) => ({ share, ...frost.commit(share) }));
  if (signing.length < MIN) throw new Error(`At least ${MIN} shares are needed to sign.`);
  const commitments = signing.map((s) => s.commitments);
  const parts = Object.fromEntries(signing.map((s) =>
    [s.share.identifier, frost.signShare(s.share, key.public, s.nonces, commitments, message)],
  ));
  const signature = frost.aggregate(key.public, commitments, message, parts);
  if (!frost.verify(signature, message, key.publicKey)) throw new Error('The threshold signature does not verify.');
  return signature;
}

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const unhex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));

/** The public package, safe to commit. */
export function publicFile(key: ThresholdKey): string {
  const { signers, commitments, verifyingShares } = key.public;
  return `${JSON.stringify({
    publicKey: hex(key.publicKey),
    signers,
    commitments: commitments.map(hex),
    verifyingShares: Object.fromEntries(Object.entries(verifyingShares).map(([id, v]) => [id, hex(v)])),
  }, null, 2)}\n`;
}

/** A passphrase must be a long random password: the encrypted file is public. */
export const MIN_PASSPHRASE = 32;

/**
 * Scrypt cost for passphrase files. Kept low enough for every agent to open the shares
 * on a small server; the protection comes from the password being long and random.
 */
const WORK_FACTOR = 15;

/** `to` is an age public key (age1...) or a passphrase. */
export async function encryptShares(key: ThresholdKey, to: string): Promise<string> {
  const encrypter = new age.Encrypter();
  if (to.startsWith('age1')) encrypter.addRecipient(to);
  else {
    if (to.length < MIN_PASSPHRASE) throw new Error(`A passphrase needs at least ${MIN_PASSPHRASE} characters.`);
    encrypter.setScryptWorkFactor(WORK_FACTOR);
    encrypter.setPassphrase(to);
  }
  const plain = JSON.stringify(key.shares.map((s) => ({ identifier: s.identifier, signingShare: hex(s.signingShare) })));
  return age.armor.encode(await encrypter.encrypt(plain));
}

export async function openKey(publicJson: string, armored: string, identity: string): Promise<ThresholdKey> {
  const file = JSON.parse(publicJson);
  const decrypter = new age.Decrypter();
  if (identity.startsWith('AGE-SECRET-KEY-')) decrypter.addIdentity(identity);
  else decrypter.addPassphrase(identity);
  const plain = await decrypter.decrypt(age.armor.decode(armored), 'text');
  const pub = {
    signers: file.signers,
    commitments: (file.commitments as string[]).map(unhex),
    verifyingShares: Object.fromEntries(
      Object.entries(file.verifyingShares as Record<string, string>).map(([id, v]) => [id, unhex(v)]),
    ),
  } as ThresholdKey['public'];
  const shares = (JSON.parse(plain) as { identifier: string; signingShare: string }[]).map((s) => ({
    identifier: s.identifier,
    signingShare: unhex(s.signingShare),
  }));
  shares.forEach((share) => frost.validateSecret(share, pub));
  return { publicKey: unhex(file.publicKey), public: pub, shares };
}

export const GROUPS = ['admin', 'agents'] as const;
export type Group = (typeof GROUPS)[number];

export const groupOf = (role: RoleName): Group => (role === 'admin' ? 'admin' : 'agents');

/** The environment variable holding the age identity that opens a group's shares. */
export const identityVar = (group: Group) =>
  group === 'admin' ? 'FROST_ADMIN_AGE_IDENTITY' : 'FROST_AGENTS_AGE_IDENTITY';

export const thresholdPaths = (dir: string, group: Group) => ({
  public: `${dir}threshold-${group}.json`,
  shares: `${dir}threshold-${group}-shares.age`,
});

/** The committed public key, or undefined when the group has no threshold key. */
export function committedPublicKey(dir: string, group: Group): Uint8Array | undefined {
  const path = thresholdPaths(dir, group).public;
  return existsSync(path) ? unhex(JSON.parse(readFileSync(path, 'utf8')).publicKey) : undefined;
}

export async function loadThresholdKey(
  dir: string, group: Group, identity = process.env[identityVar(group)],
): Promise<ThresholdKey> {
  const paths = thresholdPaths(dir, group);
  if (!identity) throw new Error(`${identityVar(group)} is missing. This account needs the threshold signature.`);
  if (!existsSync(paths.public) || !existsSync(paths.shares)) {
    throw new Error(`threshold-${group}.json or its shares file is missing.`);
  }
  return openKey(readFileSync(paths.public, 'utf8'), readFileSync(paths.shares, 'utf8'), identity.trim());
}

/**
 * Signs for one role. The shares are opened on the first signature, but a missing
 * identity or a key that does not match the deployment fails straight away.
 */
export function thresholdSigner(dir: string, group: Group, expected: string) {
  if (!process.env[identityVar(group)]) {
    throw new Error(`${identityVar(group)} is missing. This deployment requires the threshold signature.`);
  }
  const committed = committedPublicKey(dir, group);
  if (!committed || Buffer.from(committed).toString('hex') !== expected) {
    throw new Error(`threshold-${group}.json does not match the key in deployments.json.`);
  }
  let key: Promise<ThresholdKey> | undefined;
  return async (payload: Uint8Array) => thresholdSign(await (key ??= loadThresholdKey(dir, group)), payload);
}

/**
 * Writes both groups at once, so no role is left without one. Refuses to overwrite:
 * an account set to the old key could no longer be used.
 */
export async function writeThresholdKeys(dir: string, recipients: Record<Group, string>) {
  if (recipients.admin === recipients.agents) throw new Error('Admin and agents need different keys or passwords.');
  if (GROUPS.some((g) => Object.values(thresholdPaths(dir, g)).some((path) => existsSync(path)))) {
    throw new Error('A threshold key already exists. Rotate the accounts before replacing it.');
  }
  const made = await Promise.all(GROUPS.map(async (group) => {
    const key = generate();
    return { group, key, armored: await encryptShares(key, recipients[group]) };
  }));
  for (const { group, key, armored } of made) {
    const paths = thresholdPaths(dir, group);
    writeFileSync(paths.shares, armored, { flag: 'wx' });
    writeFileSync(paths.public, publicFile(key), { flag: 'wx' });
  }
  return Object.fromEntries(made.map((m) => [m.group, m.key.publicKey])) as Record<Group, Uint8Array>;
}
