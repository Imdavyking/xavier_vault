// A sample buyer: an agent with its own testnet key that pays for Xavier's data over x402.
//   npm run agent                      buy the report
//   npm run agent -- "why did you sell?"   buy an answer
import { appendFileSync } from 'node:fs';
import { Asset, Keypair, Operation, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { x402Client } from '@x402/core/client';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { wrapFetchWithPayment } from '@x402/fetch';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme } from '@x402/stellar/exact/client';
import { submit } from './chain.ts';
import { deployments, env, root } from './config.ts';
import { NETWORK, PAID_ROUTES, type PaidPath } from './x402.ts';
import { usdBalance } from './vault.ts';

const { usd } = deployments();

let secretKey = process.env.AGENT_SECRET;
if (!secretKey) {
  secretKey = Keypair.random().secret();
  appendFileSync(`${root}.env`, `\nAGENT_SECRET=${secretKey}\n`, { mode: 0o600 });
}
const agent = Keypair.fromSecret(secretKey);

/** First run: create the account and trust USDC. The USDC itself comes from Circle's faucet. */
async function fund() {
  const server = new rpc.Server(env.rpcUrl);
  const exists = await server.getAccount(agent.publicKey()).then(() => true, () => false);
  if (!exists) {
    const res = await fetch(`https://friendbot.stellar.org?addr=${agent.publicKey()}`);
    if (!res.ok) throw new Error(`friendbot failed with status ${res.status}`);
  }
  if ((await usdBalance(agent.publicKey()).catch(() => 0n)) >= 1_000_000n) return;
  const tx = new TransactionBuilder(await server.getAccount(agent.publicKey()), {
    fee: '100000', networkPassphrase: env.passphrase,
  }).addOperation(Operation.changeTrust({ asset: new Asset(usd.code, usd.issuer) })).setTimeout(120).build();
  tx.sign(agent);
  await submit(tx);
  if ((await usdBalance(agent.publicKey())) >= 1_000_000n) return;
  console.log(`Send test USDC to ${agent.publicKey()} from https://faucet.circle.com (Stellar Testnet), then run again.`);
  process.exit(1);
}

const question = process.argv[2];
const path: PaidPath = question ? '/api/x402/ask' : '/api/x402/report';

// Only ever pay USDC, and never more than the listed price.
const client = new x402Client()
  .register(NETWORK, new ExactStellarScheme(createEd25519Signer(agent.secret(), NETWORK), { url: env.rpcUrl }))
  .registerPolicy((_, options) =>
    options.filter((o) => o.asset === usd.contract && BigInt(o.amount) <= BigInt(PAID_ROUTES[path].amount)));

await fund();
const url = new URL(path, env.webUrl);
if (question) url.searchParams.set('q', question);
const res = await wrapFetchWithPayment(fetch, client)(url);
console.log(res.status, await res.text());
const receipt = res.headers.get('payment-response');
if (receipt) console.log('paid in transaction', decodePaymentResponseHeader(receipt).transaction);
