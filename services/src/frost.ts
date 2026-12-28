// FROST(Ed25519) 3-of-5 threshold key: the third signature on the admin account.
// The key comes from distributed key generation, never from MASTER_SECRET, and is never
// assembled. The five shares are stored together, encrypted with age.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ed25519_FROST as frost } from '@noble/curves/ed25519.js';
import * as age from 'age-encryption';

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

export async function encryptShares(key: ThresholdKey, recipient: string): Promise<string> {
  const encrypter = new age.Encrypter();
  encrypter.addRecipient(recipient);
  const plain = JSON.stringify(key.shares.map((s) => ({ identifier: s.identifier, signingShare: hex(s.signingShare) })));
  return age.armor.encode(await encrypter.encrypt(plain));
}

export async function openKey(publicJson: string, armored: string, identity: string): Promise<ThresholdKey> {
  const file = JSON.parse(publicJson);
  const decrypter = new age.Decrypter();
  decrypter.addIdentity(identity);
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

export const thresholdPaths = (dir: string) => ({
  public: `${dir}threshold.json`,
  shares: `${dir}threshold-shares.age`,
});

/** The committed public key, or undefined when no threshold key has been generated. */
export function committedPublicKey(dir: string): Uint8Array | undefined {
  const path = thresholdPaths(dir).public;
  return existsSync(path) ? unhex(JSON.parse(readFileSync(path, 'utf8')).publicKey) : undefined;
}

export async function loadThresholdKey(dir: string, identity = process.env.FROST_AGE_IDENTITY): Promise<ThresholdKey> {
  const paths = thresholdPaths(dir);
  if (!identity) throw new Error('FROST_AGE_IDENTITY is missing. The admin account needs the threshold signature.');
  if (!existsSync(paths.public) || !existsSync(paths.shares)) {
    throw new Error('threshold.json or threshold-shares.age is missing.');
  }
  return openKey(readFileSync(paths.public, 'utf8'), readFileSync(paths.shares, 'utf8'), identity.trim());
}

/** Refuses to overwrite: an account set to the old key could no longer be used. */
export async function writeThresholdKey(dir: string, recipient: string): Promise<Uint8Array> {
  const paths = thresholdPaths(dir);
  if (existsSync(paths.public) || existsSync(paths.shares)) {
    throw new Error('A threshold key already exists. Rotate the account before replacing it.');
  }
  const key = generate();
  const armored = await encryptShares(key, recipient);
  writeFileSync(paths.shares, armored, { flag: 'wx' });
  writeFileSync(paths.public, publicFile(key), { flag: 'wx' });
  return key.publicKey;
}
