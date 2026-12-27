// Runs the rounds and decides when to sync a market with the rules. The contract decides the size.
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
const vetoed = new Map<string, number>();

const note = async (facts: string) => bytes(await saveNote(await explain(facts)));

loop('strategist', env.loopSeconds, async () => {
  const d = deployments();
  const [state, rules, proposals] = await Promise.all([getState(), getRules(), recentProposals()]);
  const now = BigInt(Math.floor(Date.now() / 1000));
  const end = await read<bigint>(d.vault, 'round_close');
  if (now >= end) {
    // Settle first, then give users a day to move money before the next round.
    const open = state.markets.find((m) => m.units > 0n);
    if (open) console.log(`[strategist] round over, closed ${open.symbol} in ${(await noether.close(open.symbol)).hash}`);
    // Start only when there is something to open, so money is never locked for nothing.
    else if (!state.paused && state.markets.some((m) => m.target > 0n) && (end === 0n || now >= end + 86_400n)) await invoke(role.signer, d.vault, 'start_round', []);
    return;
  }

  for (const p of proposals) {
    if (p.status === Status.Vetoed && !vetoed.has(`${p.id}`)) {
      vetoed.set(`${p.id}`, Date.now());
      vetoed.set(p.symbol, Date.now());
    }
    const pending = p.expires > now && (p.status === Status.Pending || p.status === Status.Approved);
    if (!pending) continue;
    // Skip a proposal the market has since outrun, so it cannot block an unwind.
    const live = state.markets.find((m) => m.symbol === p.symbol)!;
    if (p.adds_risk ? live.target <= live.units : live.units <= p.target) continue;
    if (p.adds_risk && p.status !== Status.Approved) return; // waiting for the Sentinel
    const facts = `Strategist executed proposal ${p.id}: ${p.adds_risk ? 'opened' : 'closed'} the ${p.symbol} spot and its short on Noether.`;
    const { hash } = await noether.execute(p.id, p.symbol, p.adds_risk, await saveNote(await explain(facts)));
    console.log(`[strategist] executed #${p.id} in ${hash}`);
    return;
  }
  if (state.nav === 0n) return;

  // Reductions first, then the best-funded market.
  const ordered = [...state.markets].sort(
    (a, b) => Number(a.target > a.units) - Number(b.target > b.units) || Number(b.rate_bps - a.rate_bps),
  );
  for (const m of ordered) {
    const change = m.target - m.units;
    if (change === 0n) continue;
    if (change > 0n) {
      if (state.paused || Date.now() - (vetoed.get(m.symbol) ?? 0) < COOLDOWN) continue;
      // Skip when idle dollars above the buffer cannot fund a meaningful trade.
      const spare = state.idle - (state.nav * BigInt(rules.buffer_bps)) / 10_000n;
      if (spare <= state.nav / 100n) continue;
    }
    const facts = [
      `Strategist proposes to ${change > 0n ? 'open' : 'close'} the ${m.symbol} hedge.`,
      `Funding is ${Number(m.rate_bps) / 100}% a year (positive pays our short).`,
      `Held ${num(m.units)} units, rules call for ${num(m.target)} units at $${price(m.price).toFixed(2)}.`,
    ].join(' ');
    const { value: id, hash } = await invoke(role.signer, d.vault, 'propose', [sym(m.symbol), await note(facts)]);
    console.log(`[strategist] proposed #${id} for ${m.symbol} in ${hash}`);
    return; // one trade at a time keeps sizing against fresh balances
  }
});
