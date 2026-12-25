// Testnet check for the hybrid account. Needs only Friendbot: deploys one throwaway
// account, makes it authorize a call, then confirms that a wrong signature is refused.
//   ./scripts/build-pq.sh && (cd services && npm run pq:smoke)
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Address, Keypair, Operation } from '@stellar/stellar-sdk';
import { invoke, send } from './chain.ts';
import { env, root } from './config.ts';
import { ensureFunded } from './fund.ts';
import { bytesPair, pqKeys, type HybridSigner } from './pq.ts';

if (env.passphrase !== 'Test SDF Network ; September 2015') throw new Error('Testnet only.');

const key = Keypair.random();
await ensureFunded(key);
const pq = pqKeys(randomBytes(32).toString('hex'));
const keys = bytesPair(key.rawPublicKey(), pq.publicKey);

const wasm = readFileSync(`${root}target/pq_account.opt.wasm`);
await send(key, Operation.uploadContractWasm({ wasm }));
const deployed = await send(key, Operation.createCustomContract({
  address: new Address(key.publicKey()),
  wasmHash: createHash('sha256').update(wasm).digest(),
  salt: randomBytes(32),
  constructorArgs: [keys],
}));
const address = deployed.value as string;
console.log(`account ${address}`);

const signer: HybridSigner = { key, address, pqSecret: pq.secretKey };
// rotate() to the same keys: a harmless call that requires the account's authorization.
const { hash } = await invoke(signer, address, 'rotate', [keys]);
console.log(`PASS hybrid signature accepted: https://stellar.expert/explorer/testnet/tx/${hash}`);

async function refused(label: string, bad: HybridSigner) {
  try {
    await invoke(bad, address, 'rotate', [keys]);
  } catch (error) {
    // Only a failed authorization counts; a network error must not pass as a refusal.
    if (!/Auth|Crypto/.test((error as Error).message)) throw error;
    console.log(`PASS refused: ${label}`);
    return;
  }
  throw new Error(`FAIL: ${label} was accepted`);
}
await refused('wrong ML-DSA key', { ...signer, pqSecret: pqKeys(randomBytes(32).toString('hex')).secretKey });
const other = Keypair.random();
await refused('wrong Ed25519 key', {
  ...signer,
  key: { publicKey: () => key.publicKey(), sign: (data: Buffer) => other.sign(data) } as unknown as Keypair,
});
