// Deploys everything to testnet and writes .env and deployments.json.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import {
  Address, Asset, Keypair, Operation, TransactionBuilder, xdr,
} from '@stellar/stellar-sdk';
import { addr, i128, invoke, otherAsset, read, send, server, str, struct, submit, sym, u32, u64 , bytes } from './chain.ts';
import { CCTP, deploymentsPath, derivedSecret, env, pqSeedFor, root } from './config.ts';
import { MARKETS } from './prices.ts';
import { bytesPair, bytesTriple, pqKeys, ROLES, seedVar, type HybridSigner, type RoleName } from './pq.ts';
import { committedPublicKey, groupOf, GROUPS, loadThresholdKey, thresholdSign } from './frost.ts';

/** Published stellar-accounts v0.8.0 testnet build and WebAuthn verifier. */
const ACCOUNT_WASM_HASH = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
const WEBAUTHN_VERIFIER = 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F';

if (env.passphrase !== 'Test SDF Network ; September 2015') {
  throw new Error('This script creates test assets and is for testnet only.');
}
for (const name of ['price_feed', 'spot_desk', 'vault', 'pq_account']) {
  if (!existsSync(`${root}target/${name}.opt.wasm`)) throw new Error('Contracts not built. Run scripts/build.sh first.');
}

const envPath = `${root}.env`;
const usd = (n: number) => i128(BigInt(n) * 10_000_000n);
/** Noether's testnet USDC (its perps take no other) and its router. */
const NOETHER_USDC = 'CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4';
const NOETHER_ROUTER = 'CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG';
/** Testnet oracles: Reflector's CEX/DEX feed, RedStone's multi-feed adapter and Chainlink's proxy. */
const REFLECTOR = 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63';
const REDSTONE = 'CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3';
const CHAINLINK = 'CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4';
/** First 8 bytes of each Chainlink data id; the other 24 are zero. */
const CHAINLINK_IDS: Record<string, string> = {
  BTC: '01a0b4d920000332', ETH: '01d585327c000332', XLM: '017be2f55a000332',
};
/** Real testnet USDC can't be minted, so the spot desk is seeded small. */
const SEED_TOTAL = 5;

/** Keys are generated once and reused, so a failed run can be repeated. */
function key(name: string): Keypair {
  const existing = process.env[name] || derivedSecret(name);
  if (existing) return Keypair.fromSecret(existing);
  const pair = Keypair.random();
  appendFileSync(envPath, `${name}=${pair.secret()}\n`, { mode: 0o600 });
  return pair;
}

/** Derived from MASTER_SECRET when set; otherwise generated once and kept in .env. */
function pqSeed(role: RoleName): string {
  const name = seedVar(role);
  const existing = pqSeedFor(name);
  if (existing) return existing;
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

// With committed threshold keys, every role account also requires that signature.
// Both are opened before anything is spent.
const committed = GROUPS.filter((g) => committedPublicKey(root, g));
if (committed.length === 1) throw new Error('Only one threshold key is committed. Both admin and agents are needed.');
const groups = committed.length
  ? { admin: await loadThresholdKey(root, 'admin'), agents: await loadThresholdKey(root, 'agents') }
  : undefined;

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
  const group = groups?.[groupOf(r)];
  const address = group
    ? await deploy(admin, 'threshold_account', [bytesTriple(roleKeys[r].rawPublicKey(), pq[r].publicKey, group.publicKey)])
    : await deploy(admin, 'pq_account', [bytesPair(roleKeys[r].rawPublicKey(), pq[r].publicKey)]);
  roles[r] = { key: roleKeys[r], address, pqSecret: pq[r].secretKey };
  if (group) roles[r].threshold = (payload) => thresholdSign(group, payload);
}

console.log('Deploying contracts');
const feed = await deploy(admin, 'price_feed', [
  struct({
    reflector: addr(REFLECTOR), redstone: addr(REDSTONE),
    feeds: struct(Object.fromEntries(MARKETS.map((m) => [m.symbol, str(m.symbol)]))),
    reflector_max_age: u64(900), redstone_max_age: u64(93_600), max_gap_bps: u32(200),
    chainlink: addr(CHAINLINK), chainlink_max_age: u64(93_600),
    chainlink_feeds: struct(Object.fromEntries(MARKETS.flatMap((m) => {
      const id = CHAINLINK_IDS[m.symbol];
      return id ? [[m.symbol, bytes(Buffer.from(id.padEnd(64, '0'), 'hex'))]] : [];
    }))),
  }),
]);
// Stop here rather than finish a deployment that cannot price a market.
for (const m of MARKETS) {
  const fresh = await read<bigint[]>(feed, 'sources', [otherAsset(m.symbol)]);
  console.log(`${m.symbol}: ${fresh.length} of 3 oracles fresh`);
  if (!(await read(feed, 'lastprice', [otherAsset(m.symbol)]))) {
    throw new Error(`No agreed price for ${m.symbol}: fewer than two oracles are fresh and within 2% of each other.`);
  }
}
const desk = await deploy(admin, 'spot_desk', [addr(roles.admin.address), addr(CCTP.usdc), addr(feed), u32(5), u64(1800)]);
const vault = await deploy(admin, 'vault', [
  struct({
    admin: addr(roles.admin.address), strategist: addr(roles.strategist.address), sentinel: addr(roles.sentinel.address),
    publisher: addr(roles.publisher.address), usd: addr(CCTP.usdc), oracle: addr(feed), desk: addr(desk),
    router: addr(NOETHER_ROUTER), reserve: addr(NOETHER_USDC),
  }),
  struct({
    buffer_bps: u32(500), margin_bps: u32(3333), min_margin_bps: u32(1500), enter_rate_bps: i128(500n),
    exit_rate_bps: i128(0n),  slippage_bps: u32(50), price_band_bps: u32(100),
    proposal_ttl: u64(900), max_price_age: u64(1800), min_deposit: usd(1),
  }),
]);

console.log('Seeding the spot desk and listing markets');
await invoke(crowd, CCTP.usdc, 'transfer', [addr(crowd.publicKey()), addr(desk), usd(SEED_TOTAL)]);
for (const a of assets) {
  await invoke(admin, a.id, 'mint', [addr(desk), i128(100_000n * 10_000_000n)]);
  await invoke(roles.admin, desk, 'list', [sym(a.symbol), addr(a.id)]);
  await invoke(roles.admin, vault, 'add_market', [sym(a.symbol), u32(a.weightBps)]);
  console.log(`  ${a.symbol} ready`);
}

writeFileSync(
  deploymentsPath,
  JSON.stringify(
    {
      network: 'testnet', vault, priceFeed: feed, desk, router: NOETHER_ROUTER, reserve: NOETHER_USDC,
      usd: { contract: CCTP.usdc, code: 'USDC', issuer: CCTP.issuer },
      assets: assets.map((a) => ({ symbol: a.symbol, contract: a.id })),
      accountWasmHash: ACCOUNT_WASM_HASH, webauthnVerifier: WEBAUTHN_VERIFIER,
      accounts: Object.fromEntries(ROLES.map((r) => [r, roles[r].address])),
      threshold: groups &&
        Object.fromEntries(ROLES.map((r) => [r, Buffer.from(groups[groupOf(r)].publicKey).toString('hex')])),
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
console.log('Fund the Noether USDC reserve on /app before the agents can open positions.');
console.log('Done. Wrote deployments.json and DEPLOYMENTS.md.');
