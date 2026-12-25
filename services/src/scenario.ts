// Pushes the test market around so the guard rails can be seen working.
//   npm run scenario -- bears   shorts pile in, funding turns, the vault unwinds
//   npm run scenario -- calm    closes those shorts again
//   npm run scenario -- spike   the S&P 500 jumps 20%, thinning the short
import { Keypair } from '@stellar/stellar-sdk';
import { addr, bool, i128, invoke, otherAsset, read, sym } from './chain.ts';
import { deployments, secret } from './config.ts';
import { loadRole } from './roles.ts';
import { toFeed } from './prices.ts';

const d = deployments();
const crowd = Keypair.fromSecret(secret('CROWD_SECRET'));
const me = addr(crowd.publicKey());
const mode = process.argv[2];

if (mode === 'bears') {
  const { long_size } = await read(d.perp, 'market_info', [sym('XAU')]);
  const size = long_size * 3n;
  // About 8x margin, to stay within the little USDC the seed account has left.
  const last = await read(d.priceFeed, 'lastprice', [otherAsset('XAU')]);
  const margin = (size * last.price) / 100_000_000_000_000n / 8n;
  const r = await invoke(crowd, d.perp, 'open', [me, sym('XAU'), bool(false), i128(size), i128(margin)]);
  console.log('shorts opened', r.hash);
} else if (mode === 'calm') {
  const p = await read(d.perp, 'position', [me, sym('XAU'), bool(false)]);
  if (p.size === 0n) throw new Error('no shorts to close');
  console.log('shorts closed', (await invoke(crowd, d.perp, 'close', [me, sym('XAU'), bool(false), i128(p.size)])).hash);
} else if (mode === 'spike') {
  const publisher = loadRole('publisher').signer;
  const last = await read(d.priceFeed, 'lastprice', [otherAsset('SPY')]);
  const next = (Number(last.price) / 1e14) * 1.2;
  console.log('price set', (await invoke(publisher, d.priceFeed, 'set_price', [otherAsset('SPY'), i128(toFeed(next))])).hash);
  // Protect at once: in live mode the keeper's next update restores the real price.
  console.log('short protected', (await invoke(publisher, d.vault, 'protect', [sym('SPY')])).hash);
} else {
  console.log('usage: npm run scenario -- bears|calm|spike');
}
