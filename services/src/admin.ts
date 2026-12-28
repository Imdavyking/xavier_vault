// Adds the threshold signature to the admin signer when its account asks for one.
import { read } from './chain.ts';
import { root } from './config.ts';
import { loadThresholdKey, thresholdSign } from './frost.ts';
import type { HybridSigner } from './pq.ts';

export async function withThreshold(signer: HybridSigner): Promise<HybridSigner> {
  const { threshold } = await read<{ threshold?: Buffer }>(signer.address, 'keys');
  if (!threshold) return signer;
  const key = await loadThresholdKey(root);
  if (!Buffer.from(key.publicKey).equals(threshold)) {
    throw new Error('threshold.json does not match the key held by the admin account.');
  }
  return { ...signer, threshold: (payload) => thresholdSign(key, payload) };
}
