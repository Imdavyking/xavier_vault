// Decides when to sync a market with the rules. The contract decides the size.
import { Keypair } from '@stellar/stellar-sdk';
import { bytes, invoke, sym, u64 } from './chain.ts';
import { deployments, env, secret } from './config.ts';
import { explain } from './llm.ts';
import { loop } from './loop.ts';
import { saveNote } from './notes.ts';
import { Status, getRules, getState, num, price, recentProposals } from './vault.ts';

const key = Keypair.fromSecret(secret('STRATEGIST_SECRET'));
/** After a veto, wait before asking again for the same market. */
const COOLDOWN = 600_000;
const vetoed = new Map<string, number>();

const note = async (facts: string) => bytes(saveNote(await explain(facts)));

loop('strategist', env.loopSeconds, async () => {
  const d = deployments();
  const [state, rules, proposals] = await Promise.all([getState(), getRules(), recentProposals()]);
  const now = BigInt(Math.floor(Date.now() / 1000));

  for (const p of proposals) {
    if (p.status === Status.Vetoed && !vetoed.has(`${p.id}`)) {
      vetoed.set(`${p.id}`, Date.now());
      vetoed.set(p.symbol, Date.now());
    }
    const open = p.expires > now && (p.status === Status.Pending || p.status === Status.Approved);
    if (!open) continue;
    // Skip a proposal the market has since outrun, so it cannot block an unwind.
    const live = state.markets.find((m) => m.symbol === p.symbol)!;
    if (p.adds_risk ? live.target <= live.units : live.units <= p.target) continue;
    if (p.adds_risk && p.status !== Status.Approved) return; // waiting for the Sentinel
    const facts = `Strategist executed proposal ${p.id}: ${p.symbol} hedge moves towards ${num(p.target)} units, long spot and short perp in equal size.`;
    const { hash } = await invoke(key, d.vault, 'execute', [u64(p.id), await note(facts)]);
    console.log(`[strategist] executed #${p.id} in ${hash}`);
    return;
  }
  if (state.nav === 0n) return;

  // Reductions first.
  const ordered = [...state.markets].sort((a, b) => Number(a.target > a.units) - Number(b.target > b.units));
  for (const m of ordered) {
    const change = m.target - m.units;
    const size = change < 0n ? -change : change;
    const value = (size * m.price) / 100_000_000_000_000n;
    const exit = m.target === 0n && m.units > 0n;
    if (size === 0n || (!exit && value * 10_000n < state.nav * BigInt(rules.drift_bps))) continue;
    if (change > 0n) {
      if (state.paused || Date.now() - (vetoed.get(m.symbol) ?? 0) < COOLDOWN) continue;
      // Skip when idle dollars above the buffer cannot fund a meaningful trade.
      const spare = state.idle - (state.nav * BigInt(rules.buffer_bps)) / 10_000n;
      if (spare * 10_000n < state.nav * BigInt(rules.drift_bps)) continue;
    }
    const facts = [
      `Strategist proposes to ${change > 0n ? 'add to' : exit ? 'close' : 'trim'} the ${m.symbol} hedge.`,
      `Funding is ${Number(m.rate_bps) / 100}% a year (positive pays our short).`,
      `Held ${num(m.units)} units, rules call for ${num(m.target)} units at $${price(m.price).toFixed(2)}.`,
    ].join(' ');
    const { value: id, hash } = await invoke(key, d.vault, 'propose', [sym(m.symbol), await note(facts)]);
    console.log(`[strategist] proposed #${id} for ${m.symbol} in ${hash}`);
    return; // one trade at a time keeps sizing against fresh balances
  }
});
