// Who holds each role: a hybrid PqAccount if the deployment has one, otherwise the plain account.
import { Keypair } from '@stellar/stellar-sdk';
import { deployments, pqSeedFor, root, secret } from './config.ts';
import { groupOf, thresholdSigner } from './frost.ts';
import { pqKeys, seedVar, type HybridSigner, type RoleName } from './pq.ts';

export function loadRole(role: RoleName) {
  const key = Keypair.fromSecret(secret(`${role.toUpperCase()}_SECRET`));
  const account = deployments().accounts?.[role];
  if (!account) return { key, address: key.publicKey(), signer: key };
  const seed = pqSeedFor(seedVar(role));
  if (!seed) throw new Error(`${seedVar(role)} is missing. This deployment requires post-quantum signatures.`);
  const signer: HybridSigner = { key, address: account, pqSecret: pqKeys(seed).secretKey };
  const group = deployments().threshold?.[role];
  if (group) signer.threshold = thresholdSigner(root, groupOf(role), group);
  return { key, address: account, signer };
}
