import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Keypair } from '@stellar/stellar-sdk';
import { config as dotenv } from 'dotenv';

export const root = fileURLToPath(new URL('../../', import.meta.url));
dotenv({ path: `${root}.env`, quiet: true });

export const deploymentsPath = `${root}deployments.json`;

export const env = {
  rpcUrl: process.env.RPC_URL ?? 'https://soroban-testnet.stellar.org',
  passphrase: process.env.NETWORK_PASSPHRASE ?? 'Test SDF Network ; September 2015',
  port: Number(process.env.PORT ?? 8787),
  webUrl: process.env.WEB_URL ?? `http://localhost:${process.env.PORT ?? 8787}`,
  priceMode: (process.env.PRICE_MODE === 'sim' ? 'sim' : 'live') as 'sim' | 'live',
  llmKey: process.env.OPENROUTER_API_KEY,
  llmModel: process.env.OPENROUTER_MODEL || 'anthropic/claude-haiku-5.5',
  // Reflector's testnet fiat oracle. Set GOLD_SOURCE=off to publish gold ourselves.
  goldSource: process.env.GOLD_SOURCE ?? 'CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W',
  loopSeconds: Number(process.env.LOOP_SECONDS ?? 30),
};

/** Circle CCTP on Stellar testnet, from Circle's documentation. */
export const CCTP = {
  stellarDomain: 27,
  forwarder: 'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ',
  /** Circle's testnet USDC: the classic asset issuer and its token contract. */
  issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  usdc: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
  irisUrl: 'https://iris-api-sandbox.circle.com',
  sourceDomains: [0, 3, 5, 6],
};

export interface Deployments {
  network: string;
  vault: string;
  priceFeed: string;
  desk: string;
  perp: string;
  usd: { contract: string; code: string; issuer: string };
  assets: { symbol: string; contract: string }[];
  accountWasmHash: string;
  /** Upstream oracle gold is read from, or null if this project publishes it. */
  goldSource: string | null;
  webauthnVerifier: string;
  /** Hybrid Ed25519 + ML-DSA accounts holding the roles. Absent on older deployments. */
  accounts?: Record<'admin' | 'strategist' | 'sentinel' | 'publisher', string>;
  /** Confidential wrappers, added by "npm run deploy:confidential". */
  confidential?: {
    verifier: string;
    auditor: string;
    /** Ledger the tokens were deployed at, where wallets start reading events. */
    fromLedger: number;
    tokens: { xvUSD: string; XLM: string };
  };
}

export function deployments(): Deployments {
  if (!existsSync(deploymentsPath)) {
    throw new Error('deployments.json not found. Run "npm run deploy" first.');
  }
  return JSON.parse(readFileSync(deploymentsPath, 'utf8'));
}

/**
 * Hosted setups set one MASTER_SECRET instead of a key per role: each account key
 * is derived from it, so a CI deploy and the server agree without copying keys.
 */
export function derivedSecret(name: string): string | undefined {
  const master = process.env.MASTER_SECRET;
  if (!master) return undefined;
  if (master.length < 32) throw new Error('MASTER_SECRET must be at least 32 characters.');
  return Keypair.fromRawEd25519Seed(createHash('sha256').update(`xavier:${name}:${master}`).digest()).secret();
}

/**
 * ML-DSA seed for a role: its own variable if set, otherwise derived from
 * MASTER_SECRET under a label distinct from the Ed25519 key's.
 */
export function pqSeedFor(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  const master = process.env.MASTER_SECRET;
  if (!master) return undefined;
  if (master.length < 32) throw new Error('MASTER_SECRET must be at least 32 characters.');
  return createHash('sha256').update(`xavier:pq:${name}:${master}`).digest('hex');
}

export function secret(name: string): string {
  const value = process.env[name] || derivedSecret(name);
  if (!value) throw new Error(`${name} is missing from .env. Run "npm run deploy" first.`);
  return value;
}

/**
 * Private key of the confidential token auditor: whoever holds it can read every
 * private amount. Derived from AUDITOR_SEED or MASTER_SECRET.
 */
export function auditorScalar(seed = process.env.AUDITOR_SEED ?? process.env.MASTER_SECRET): bigint | undefined {
  if (!seed) return undefined;
  if (seed.length < 32) throw new Error('The auditor seed must be at least 32 characters.');
  const hash = createHash('sha256').update(`xavier:auditor:${seed}`).digest();
  hash[0] &= 0x1f; // Keeps it below the curve order.
  return BigInt(`0x${hash.toString('hex')}`);
}
