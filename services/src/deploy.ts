// Deploys everything to testnet and writes .env and deployments.json.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import {
  Address, Asset, Keypair, Operation, TransactionBuilder, xdr,
} from '@stellar/stellar-sdk';
import { addr, i128, invoke, otherAsset, read, send, sourceMap, server, struct, submit, sym, u32, u64 } from './chain.ts';
import { CCTP, deploymentsPath, derivedSecret, env, root } from './config.ts';
import { MARKETS, toFeed } from './prices.ts';
import { bytesPair, pqKeys, ROLES, seedVar, type HybridSigner, type RoleName } from './pq.ts';

/** Published stellar-accounts v0.8.0 testnet build and WebAuthn verifier. */
const ACCOUNT_WASM_HASH = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
const WEBAUTHN_VERIFIER = 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F';

if (env.passphrase !== 'Test SDF Network ; September 2015') {
  throw new Error('This script creates test assets and is for testnet only.');
}
for (const name of ['price_feed', 'spot_desk', 'perp', 'vault', 'pq_account']) {
  if (!existsSync(`${root}target/${name}.opt.wasm`)) throw new Error('Contracts not built. Run scripts/build.sh first.');
}

const envPath = `${root}.env`;
const usd = (n: number) => i128(BigInt(n) * 10_000_000n);
/** Real testnet USDC can't be minted, so the markets are seeded small. */
const SEED = { desk: 3, pool: 5, longMargin: 2, longNotional: 6 };
const SEED_TOTAL = SEED.desk + SEED.pool + SEED.longMargin * MARKETS.length;

/** Keys are generated once and reused, so a failed run can be repeated. */
function key(name: string): Keypair {
  const existing = process.env[name] || derivedSecret(name);
  if (existing) return Keypair.fromSecret(existing);
  const pair = Keypair.random();
  appendFileSync(envPath, `${name}=${pair.secret()}\n`, { mode: 0o600 });
  return pair;
}

/**
 * ML-DSA seeds are random, never derived. With MASTER_SECRET the server cannot
 * read a CI runner's .env, so the seeds must be set as secrets beforehand.
 */
function pqSeed(role: RoleName): string {
  const name = seedVar(role);
  const existing = process.env[name];
  if (existing) return existing;
  if (process.env.MASTER_SECRET) throw new Error(`${name} is missing. Run "npm run pq:keys" and store the four seeds as secrets.`);
  const seed = randomBytes(32).toString('hex');
  appendFileSync(envPath, `${name}=${seed}\n`, { mode: 0o600 });
  return seed;
}

async function friendbot(pair: Keypair) {
  try {
    await server.getAccount(pair.publicKey());
  } catch {
    const res = await fetch(`https://friendbot.stellar.org?addr=${pair.publicKey()}`);
    if (!res.ok) throw new Error(`friendbot failed with status ${res.status}`);
  }
}

async function classic(signer: Keypair, op: xdr.Operation) {
  const account = await server.getAccount(signer.publicKey());
  const tx = new TransactionBuilder(account, { fee: '100000', networkPassphrase: env.passphrase })
    .addOperation(op).setTimeout(120).build();
  tx.sign(signer);
  return submit(tx);
}

async function assetContract(admin: Keypair, code: string) {
  const asset = new Asset(code, admin.publicKey());
  const id = asset.contractId(env.passphrase);
  try {
    await send(admin, Operation.createStellarAssetContract({ asset }));
  } catch (error) {
    console.log(`  ${code} asset contract already exists or failed: ${(error as Error).message.slice(0, 80)}`);
  }
  return { asset, id };
}

async function deploy(admin: Keypair, name: string, args: xdr.ScVal[]) {
  const wasm = readFileSync(`${root}target/${name}.opt.wasm`);
  await send(admin, Operation.uploadContractWasm({ wasm }));
  const { value, hash } = await send(
    admin,
    Operation.createCustomContract({
      address: new Address(admin.publicKey()),
      wasmHash: createHash('sha256').update(wasm).digest(),
      salt: randomBytes(32),
      constructorArgs: args,
    }),
  );
  console.log(`  ${name}: ${value} (tx ${hash})`);
  record.push([name, value as string, hash]);
  return value as string;
}

const record: [string, string, string][] = [];
const admin = key('ADMIN_SECRET');
const strategist = key('STRATEGIST_SECRET');
const sentinel = key('SENTINEL_SECRET');
const publisher = key('PUBLISHER_SECRET');
const sponsor = key('SPONSOR_SECRET');
const crowd = key('CROWD_SECRET');
const facilitator = key('FACILITATOR_SECRET');
// Read every seed before spending anything, so a missing one fails early.
const pq = Object.fromEntries(ROLES.map((r) => [r, pqKeys(pqSeed(r))])) as Record<RoleName, ReturnType<typeof pqKeys>>;

console.log('Funding accounts');
for (const pair of [admin, strategist, sentinel, publisher, sponsor, crowd, facilitator]) await friendbot(pair);

// The seed account supplies the dollars, so check for them before deploying anything.
await classic(crowd, Operation.changeTrust({ asset: new Asset('USDC', CCTP.issuer) }));
const held = await read<bigint>(CCTP.usdc, 'balance', [addr(crowd.publicKey())]);
if (held < BigInt(SEED_TOTAL) * 10_000_000n) {
  console.log(`\nSend test USDC to ${crowd.publicKey()}`);
  console.log(`  https://faucet.circle.com (network: Stellar Testnet). Needed: ${SEED_TOTAL}, held: ${Number(held) / 1e7}.`);
  console.log('Then run this again.');
  process.exit(1);
}

console.log('Issuing test assets');
const assets = [];
for (const m of MARKETS) assets.push({ ...m, ...(await assetContract(admin, m.symbol)) });

console.log('Deploying role accounts');
const roleKeys: Record<RoleName, Keypair> = { admin, strategist, sentinel, publisher };
const roles = {} as Record<RoleName, HybridSigner>;
for (const r of ROLES) {
  const address = await deploy(admin, 'pq_account', [bytesPair(roleKeys[r].rawPublicKey(), pq[r].publicKey)]);
  roles[r] = { key: roleKeys[r], address, pqSecret: pq[r].secretKey };
}

console.log('Deploying contracts');
// Use the upstream gold price only if it answers with a fresh, plausible value.
let goldSource: string | null = null;
if (env.goldSource !== 'off') {
  const [last, decimals] = await Promise.all([
    read<{ price: bigint; timestamp: bigint } | undefined>(env.goldSource, 'lastprice', [otherAsset('XAU')]),
    read<number>(env.goldSource, 'decimals'),
  ]);
  const price = last ? Number(last.price) / 10 ** decimals : 0;
  const age = last ? Math.floor(Date.now() / 1000) - Number(last.timestamp) : Infinity;
  if (price < 1000 || price > 20000 || age > 900) {
    throw new Error(`Gold oracle check failed (price ${price}, age ${age}s). Retry, or set GOLD_SOURCE=off in .env.`);
  }
  goldSource = env.goldSource;
  console.log(`  gold read from ${goldSource}: $${price.toFixed(2)}, ${age}s old`);
}
const feed = await deploy(admin, 'price_feed', [
  addr(roles.publisher.address),
  sourceMap(goldSource ? [['XAU', goldSource]] : []),
]);
const desk = await deploy(admin, 'spot_desk', [addr(roles.admin.address), addr(CCTP.usdc), addr(feed), u32(5), u64(1800)]);
const perp = await deploy(admin, 'perp', [
  addr(roles.admin.address), addr(CCTP.usdc), addr(feed), u32(5), u32(500), u32(10), u64(1800),
]);
const vault = await deploy(admin, 'vault', [
  struct({
    admin: addr(roles.admin.address), strategist: addr(roles.strategist.address), sentinel: addr(roles.sentinel.address),
    usd: addr(CCTP.usdc), oracle: addr(feed), desk: addr(desk), perp: addr(perp),
  }),
  struct({
    buffer_bps: u32(500), margin_bps: u32(3333), min_margin_bps: u32(1500), enter_rate_bps: i128(500n),
    exit_rate_bps: i128(0n), drift_bps: u32(100), slippage_bps: u32(50), price_band_bps: u32(100),
    proposal_ttl: u64(900), max_price_age: u64(1800), min_deposit: usd(1),
  }),
]);

console.log('Seeding liquidity and markets');
for (const [to, amount] of [[desk, SEED.desk], [perp, SEED.pool]] as const) {
  await invoke(crowd, CCTP.usdc, 'transfer', [addr(crowd.publicKey()), addr(to), usd(amount)]);
}
for (const a of assets) {
  if (!(a.symbol === 'XAU' && goldSource)) {
    await invoke(roles.publisher, feed, 'set_price', [otherAsset(a.symbol), i128(toFeed(a.seed))]);
  }
  const current = await read<{ price: bigint }>(feed, 'lastprice', [otherAsset(a.symbol)]);
  const price = Number(current.price) / 1e14;
  await invoke(admin, a.id, 'mint', [addr(desk), i128(100_000n * 10_000_000n)]);
  await invoke(roles.admin, desk, 'list', [sym(a.symbol), addr(a.id)]);
  await invoke(roles.admin, perp, 'add_market', [sym(a.symbol), i128(300n), i128(3000n), i128(5000n)]);
  await invoke(roles.admin, vault, 'add_market', [sym(a.symbol), u32(a.weightBps)]);
  // Leveraged longs, so funding starts out paying the short side.
  const size = BigInt(Math.floor((SEED.longNotional / price) * 1e7));
  await invoke(crowd, perp, 'open', [
    addr(crowd.publicKey()), sym(a.symbol), xdr.ScVal.scvBool(true), i128(size), usd(SEED.longMargin),
  ]);
  console.log(`  ${a.symbol} ready`);
}

writeFileSync(
  deploymentsPath,
  JSON.stringify(
    {
      network: 'testnet', vault, priceFeed: feed, desk, perp,
      usd: { contract: CCTP.usdc, code: 'USDC', issuer: CCTP.issuer },
      assets: assets.map((a) => ({ symbol: a.symbol, contract: a.id })),
      accountWasmHash: ACCOUNT_WASM_HASH, webauthnVerifier: WEBAUTHN_VERIFIER, goldSource,
      accounts: Object.fromEntries(ROLES.map((r) => [r, roles[r].address])),
    },
    null, 2,
  ),
);
writeFileSync(
  `${root}DEPLOYMENTS.md`,
  [
    '# Testnet deployment', '',
    '| Contract | ID | Deploy transaction |', '| --- | --- | --- |',
    ...record.map(([name, id, hash]) =>
      `| ${name} | [${id}](https://stellar.expert/explorer/testnet/contract/${id}) | [${hash.slice(0, 12)}](https://stellar.expert/explorer/testnet/tx/${hash}) |`),
    '',
  ].join('\n'),
);
console.log('Done. Wrote deployments.json and DEPLOYMENTS.md.');
