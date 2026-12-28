// Adds the threshold signature to the admin signer when its account asks for one.
// Reads the account itself, so it also works on vaults missing from deployments.json.
import { read } from './chain.ts';
import { root } from './config.ts';
import { thresholdSigner } from './frost.ts';
import type { HybridSigner } from './pq.ts';

export async function withThreshold(signer: HybridSigner): Promise<HybridSigner> {
  const { threshold } = await read<{ threshold?: Uint8Array }>(signer.address, 'keys');
  if (!threshold) return signer;
  return { ...signer, threshold: thresholdSigner(root, 'admin', Buffer.from(threshold).toString('hex')) };
}
