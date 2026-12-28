// Hybrid signing for role accounts: every authorization carries an Ed25519 and an
// ML-DSA-65 signature. The ML-DSA seed is random and independent of the Ed25519 key.
import { authorizeEntry, Keypair, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

export const ROLES = ['admin', 'strategist', 'sentinel', 'publisher'] as const;
export type RoleName = (typeof ROLES)[number];

/** Must match CONTEXT in pq-account/src/lib.rs. */
const context = new TextEncoder().encode('xavier-pq-v1');

export interface HybridSigner {
  /** Ed25519 half. Its classic account also pays the transaction fee. */
  key: Keypair;
  /** The PqAccount contract that holds the role. */
  address: string;
  pqSecret: Uint8Array;
  /** Third signature, for accounts that hold a threshold key. */
  threshold?: (payload: Uint8Array) => Uint8Array | Promise<Uint8Array>;
}

export const seedVar = (role: RoleName) => `${role.toUpperCase()}_PQ_SEED`;

export function pqKeys(seedHex: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(seedHex)) throw new Error('A PQ seed must be 64 hex characters.');
  return ml_dsa65.keygen(Buffer.from(seedHex, 'hex'));
}

/** A #[contracttype] struct of two byte strings: symbol keys in sorted order. */
export const bytesPair = (ed25519: Uint8Array, mlDsa: Uint8Array) =>
  nativeToScVal(
    { ed25519, ml_dsa: mlDsa },
    { type: { ed25519: ['symbol', null], ml_dsa: ['symbol', null] } },
  );

/** Keys or signature of a threshold account: the pair plus the threshold part. */
export const bytesTriple = (ed25519: Uint8Array, mlDsa: Uint8Array, threshold: Uint8Array) =>
  nativeToScVal(
    { ed25519, ml_dsa: mlDsa, threshold },
    { type: { ed25519: ['symbol', null], ml_dsa: ['symbol', null], threshold: ['symbol', null] } },
  );

export function signAuth(
  entry: xdr.SorobanAuthorizationEntry,
  signer: HybridSigner,
  validUntilLedger: number,
  passphrase: string,
) {
  return authorizeEntry(
    entry,
    async (_preimage, payload) => {
      const ed25519 = signer.key.sign(Buffer.from(payload));
      const mlDsa = ml_dsa65.sign(payload, signer.pqSecret, { context });
      return {
        signatureScVal: signer.threshold
          ? bytesTriple(ed25519, mlDsa, await signer.threshold(payload))
          : bytesPair(ed25519, mlDsa),
      };
    },
    validUntilLedger,
    passphrase,
    signer.address,
  );
}
