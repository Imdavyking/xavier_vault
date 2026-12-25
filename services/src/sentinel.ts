// Independent reviewer with its own key and its own price source. It can only
// approve, veto or pause. It cannot move funds.
import { Keypair } from '@stellar/stellar-sdk';
import { addr, bytes, invoke, u64 } from './chain.ts';
import { deployments, env, secret } from './config.ts';
import { complete, explain } from './llm.ts';
import { loop } from './loop.ts';
import { saveNote } from './notes.ts';
import { LIMITS, review } from './policy.ts';
import { lastQuotes, referencePrice } from './prices.ts';
import { recordCheck } from './debug.ts';
import { Status, getRules, getState, marketInfo, num, price, recentProposals } from './vault.ts';

const key = Keypair.fromSecret(secret('SENTINEL_SECRET'));
let peak = 0n;

/** A model may add a veto. It can never turn a veto into an approval. */
async function secondOpinion(facts: string): Promise<string | null> {
  if (!env.llmKey) return null;
  try {
    const answer = await complete(
      'You are a risk reviewer for a delta-neutral vault. All hard limits already passed, including the price checks. The figures are live: never judge a price against what you remember it to be. Reply "OK" unless the facts show a concrete reason to stop, in which case reply "VETO: <one sentence>".',
      facts,
    );
    return answer.startsWith('VETO:') ? answer.slice(5).trim() : null;
  } catch {
    return null;
  }
}

loop('sentinel', Math.max(5, Math.floor(env.loopSeconds / 3)), async () => {
  const d = deployments();
  const state = await getState();
  if (state.share_price > peak) peak = state.share_price;
  if (!state.paused && peak > 0n && ((peak - state.share_price) * 10_000n) / peak > 2n * BigInt(LIMITS.drawdownBps)) {
    await invoke(key, d.vault, 'pause', [addr(key.publicKey())]);
    console.log('[sentinel] paused the vault after a large drawdown');
  }

  const rules = await getRules();
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (const p of await recentProposals()) {
    if (p.status !== Status.Pending || !p.adds_risk || p.expires <= now) continue;
    const m = state.markets.find((x) => x.symbol === p.symbol)!;
    const reference = await referencePrice(p.symbol);
    const reasons = review({
      proposal: p, rules, nav: state.nav, peakSharePrice: peak, sharePrice: state.share_price,
      weightBps: m.weight_bps, livePrice: m.price, referencePrice: reference,
      requireReference: env.priceMode === 'live', market: await marketInfo(p.symbol),
    });
    if (reasons.length === 0) {
      const opinion = await secondOpinion(
        `Market ${p.symbol}. Funding ${Number(m.rate_bps) / 100}% a year. Target ${num(p.target)} units, held ${num(p.current)}. Price $${price(m.price).toFixed(2)}.${reference === null ? '' : ` Independent source: $${reference.toFixed(2)}.`}`,
      );
      if (opinion) reasons.push(opinion);
    }
    const quote = lastQuotes.get(p.symbol);
    recordCheck({
      proposal: Number(p.id), symbol: p.symbol, onchainUsd: Number(m.price) / 1e14,
      coingeckoUsd: quote?.usd ?? null, coingeckoAgeSeconds: quote?.ageSeconds ?? null,
      coingeckoError: quote?.error ?? null, decision: reasons.length ? 'veto' : 'approve',
      reasons, checkedAt: new Date().toISOString(),
    });
    const checked = reference === null ? ' Price source check skipped (no independent source in sim mode).' : ` Price checked against $${reference}.`;
    const facts = reasons.length
      ? `Sentinel vetoed proposal ${p.id} on ${p.symbol}. ${reasons.join(' ')}`
      : `Sentinel approved proposal ${p.id} on ${p.symbol}: size is within limits, the price held steady and funding still pays after our trade.${checked}`;
    const note = bytes(saveNote(await explain(facts)));
    const { hash } = await invoke(key, d.vault, reasons.length ? 'veto' : 'sign_off', [u64(p.id), note]);
    console.log(`[sentinel] ${reasons.length ? 'vetoed' : 'approved'} #${p.id} in ${hash}`);
  }
});
