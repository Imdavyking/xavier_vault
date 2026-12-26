// Adds confidential wrappers for xvUSD and XLM to an existing testnet deployment.
// The vault and markets are left as they are.
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Address, Asset, Keypair, Operation, xdr } from '@stellar/stellar-sdk';
import { H, pointToBytes, scalarMul } from 'stellar-confidential-token-sdk';
import { addr, bytes, invoke, send, server, u32 } from './chain.ts';
import { auditorScalar, deploymentsPath, deployments, env, pqSeedFor, root, secret } from './config.ts';
import { pqKeys, seedVar, type HybridSigner } from './pq.ts';

if (env.passphrase !== 'Test SDF Network ; September 2015') {
  throw new Error('The confidential contracts are not production ready. Testnet only.');
}
const current = deployments();
if (current.confidential) throw new Error('Already deployed. Remove "confidential" from deployments.json to deploy again.');
if (!current.accounts) throw new Error('This deployment has no role accounts. Redeploy the vault first.');

const wasmPath = (name: string) => `${root}target/confidential_${name}.wasm`;
for (const name of ['token', 'verifier', 'auditor']) {
  if (!existsSync(wasmPath(name))) throw new Error('Contracts not built. Run scripts/build-confidential.sh first.');
}

const seed = pqSeedFor(seedVar('admin'));
if (!seed) throw new Error('The admin post-quantum seed is missing. Set MASTER_SECRET or use the original .env.');
const pq = pqKeys(seed);
const key = Keypair.fromSecret(secret('ADMIN_SECRET'));
const admin: HybridSigner = { key, address: current.accounts.admin, pqSecret: pq.secretKey };

const record: [string, string, string][] = [];
async function deploy(name: string, wasmName: string, args: xdr.ScVal[]) {
  const wasm = readFileSync(wasmPath(wasmName));
  await send(key, Operation.uploadContractWasm({ wasm }));
  const { value, hash } = await send(
    key,
    Operation.createCustomContract({
      address: new Address(key.publicKey()),
      wasmHash: createHash('sha256').update(wasm).digest(),
      salt: randomBytes(32),
      constructorArgs: args,
    }),
  );
  console.log(`  ${name}: ${value} (tx ${hash})`);
  record.push([name, value as string, hash]);
  return value as string;
}

// Read the auditor key before spending anything. Without MASTER_SECRET it is
// generated once and kept in .env.
let scalar = auditorScalar();
if (scalar === undefined) {
  const value = randomBytes(32).toString('hex');
  appendFileSync(`${root}.env`, `AUDITOR_SEED=${value}\n`, { mode: 0o600 });
  scalar = auditorScalar(value)!;
}

const roles = [addr(admin.address), addr(admin.address)];
const verifier = await deploy('confidential_verifier', 'verifier', roles);
const auditor = await deploy('confidential_auditor', 'auditor', roles);

// CircuitType discriminants, from stellar-confidential.
const circuits = { register: 0, withdraw: 1, transfer: 2, spender_transfer: 3, set_spender: 4 };
const vks = new URL('../node_modules/stellar-confidential-token-sdk/circuits/vks/', import.meta.url);
for (const [name, type] of Object.entries(circuits)) {
  const vk = readFileSync(new URL(`${name}.vk.bin`, vks));
  await invoke(admin, verifier, 'register_verification_key', [u32(type), bytes(vk), addr(admin.address)]);
  console.log(`  registered the ${name} key`);
}
await invoke(admin, auditor, 'register_key', [
  u32(0), bytes(Buffer.from(pointToBytes(scalarMul(scalar, H)))), addr(admin.address),
]);

const fromLedger = (await server.getLatestLedger()).sequence;
const wrap = (name: string, underlying: string) =>
  deploy(name, 'token', [addr(underlying), addr(verifier), addr(auditor)]);
const tokens = {
  xvUSD: await wrap('confidential_xvUSD', current.vault),
  XLM: await wrap('confidential_XLM', Asset.native().contractId(env.passphrase)),
};

writeFileSync(
  deploymentsPath,
  JSON.stringify({ ...current, confidential: { verifier, auditor, fromLedger, tokens } }, null, 2),
);
appendFileSync(
  `${root}DEPLOYMENTS.md`,
  [
    '', '## Confidential tokens', '',
    '| Contract | ID | Deploy transaction |', '| --- | --- | --- |',
    ...record.map(([name, id, hash]) =>
      `| ${name} | [${id}](https://stellar.expert/explorer/testnet/contract/${id}) | [${hash.slice(0, 12)}](https://stellar.expert/explorer/testnet/tx/${hash}) |`),
    '',
  ].join('\n'),
);
console.log('Done. Updated deployments.json and DEPLOYMENTS.md.');
