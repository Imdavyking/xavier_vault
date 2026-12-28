// Moves a testnet vault's Noether USDC reserve to another address. Works on earlier vaults too.
import { Address, Keypair } from '@stellar/stellar-sdk';
import { withThreshold } from './admin.ts';
import { addr, i128, invoke, read } from './chain.ts';
import { pqSeedFor, secret } from './config.ts';
import { pqKeys, type HybridSigner } from './pq.ts';
import { ensureFunded } from './fund.ts';

const vault = Address.fromString(process.env.VAULT ?? '').toString();
const to = Address.fromString(process.env.DESTINATION ?? '').toString();
const dryRun = process.env.DRY_RUN === 'true';

// The vault itself names its admin and reserve token, so deployments.json is not needed.
const { admin, reserve } = await read<{ admin: string; reserve: string }>(vault, 'get_config');
const balance = (who: string) => read<bigint>(reserve, 'balance', [addr(who)]);
const show = (v: bigint) => `${Number(v) / 1e7} Noether USDC`;

const inVault = await balance(vault);
console.log(`vault ${vault}: ${show(inVault)}`);
console.log(`admin ${admin}: ${show(await balance(admin))}`);
if (dryRun) process.exit(0);

const key = Keypair.fromSecret(secret('ADMIN_SECRET'));
let signer: Keypair | HybridSigner = key;
if (admin.startsWith('C')) {
  const seed = pqSeedFor('ADMIN_PQ_SEED');
  if (!seed) throw new Error('ADMIN_PQ_SEED or MASTER_SECRET is missing.');
  signer = await withThreshold({ key, address: admin, pqSecret: pqKeys(seed).secretKey });
} else if (admin !== key.publicKey()) {
  throw new Error('This MASTER_SECRET does not hold the vault admin.');
}
await ensureFunded(key);

if (inVault > 0n) {
  const { hash } = await invoke(signer, vault, 'withdraw_reserve', [i128(inVault)]);
  console.log(`withdrawn to admin in ${hash}`);
}
// Forward everything the admin holds, so a rerun finishes a half-done run.
const held = await balance(admin);
if (held === 0n) console.log('nothing to send');
else if (to !== admin) {
  const { hash } = await invoke(signer, reserve, 'transfer', [addr(admin), addr(to), i128(held)]);
  console.log(`sent ${show(held)} to ${to} in ${hash}`);
}
