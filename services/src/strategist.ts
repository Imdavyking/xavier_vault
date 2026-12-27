// Decides when to sync a market with the rules. The contract decides the size.
import { bytes, invoke, read, sym, u64 } from './chain.ts';
import * as noether from './noether.ts';
import { deployments, env } from './config.ts';
import { loadRole } from './roles.ts';
import { explain } from './llm.ts';
import { loop } from './loop.ts';
import { saveNote } from './notes.ts';
import { Status, getRules, getState, num, price, recentProposals } from './vault.ts';

const role = loadRole('strategist');
/** After a veto, wait before asking again for the same market. */
const COOLDOWN = 600_000;
/** Set to a market (say BTC) to run its short on Noether instead of our own perp. */
const NOETHER = process.env.NOETHER_SYMBOL;
/** Set when the vault was deployed with rounds. */
const ROUNDS = Number(process.env.ROUND_SECONDS ?? 0) > 0;
const vetoed = new Map<string, number>();

const note = async (facts: string) => bytes(await saveNote(await explain(facts)));

loop('strategist', env.loopSeconds, async () => {
  const d = deployments();
  const [state, rules, proposals] = await Promise.all([getState(), getRules(), recentProposals()]);
  const now = BigInt(Math.floor(Date.now() / 1000));
  const open = NOETHER ? await noether.leg() : undefined;

  if (ROUNDS) {
    const end = await read<bigint>(d.vault, 'round_close');
    if (now >= end) {
      // Settle first, then give users a day to withdraw before the next round.
      if (open) console.log(`[strategist] round over, closed Noether short in ${(await noether.close()).hash}`);
      else if (end === 0n || now >= end + 86_400n) await invoke(role.signer, d.vault, 'start_round', []);
      return;
    }
  }

  for (const p of proposals) {
    if (p.status === Status.Vetoed && !vetoed.has(`${p.id}`)) {
      vetoed.set(`${p.id}`, Date.now());
      vetoed.set(p.symbol, Date.now());
    }
    const pending = p.expires > now && (p.status === Status.Pending || p.status === Status.Approved);
    if (!pending) continue;
    if (open && p.symbol === NOETHER) continue;
    // Skip a proposal the market has since outrun, so it cannot block an unwind.
    const live = state.markets.find((m) => m.symbol === p.symbol)!;
    if (p.adds_risk ? live.target <= live.units : live.units <= p.target) continue;
    if (p.adds_risk && p.status !== Status.Approved) return; // waiting for the Sentinel
    const facts = `Strategist executed proposal ${p.id}: ${p.symbol} hedge moves towards ${num(p.target)} units, long spot and short perp in equal size.`;
    if (NOETHER === p.symbol && p.adds_risk) {
      const saved = await saveNote(await explain(`Strategist opened proposal ${p.id}: ${p.symbol} spot with its short on Noether.`));
      console.log(`[strategist] Noether short opened in ${(await noether.open(p.id, p.symbol, saved)).hash}`);
      return;
    }
    const { hash } = await invoke(role.signer, d.vault, 'execute', [u64(p.id), await note(facts)]);
    console.log(`[strategist] executed #${p.id} in ${hash}`);
    return;
  }
  if (state.nav === 0n) return;

  // Reductions first.
  const ordered = [...state.markets].sort((a, b) => Number(a.target > a.units) - Number(b.target > b.units));
  for (const m of ordered) {
    if (open && m.symbol === NOETHER) continue;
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
    const { value: id, hash } = await invoke(role.signer, d.vault, 'propose', [sym(m.symbol), await note(facts)]);
    console.log(`[strategist] proposed #${id} for ${m.symbol} in ${hash}`);
    return; // one trade at a time keeps sizing against fresh balances
  }
});
