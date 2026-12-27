// An open position is never resized by the vault, so as deposits arrive it can end up
// far smaller than the rules allow. This picks one worth closing so it reopens bigger.
// Pure functions, so they can be tested without a chain.
import type { Rules, VaultState } from './vault.ts';

const BPS = 10_000n;
/** Noether's smallest margin, mirroring the contract. */
const MIN_COLLATERAL = 100_000_000n;
/** Extra dollars a resize must deploy, as a share of the vault, to be worth the fees. */
export const RESIZE_GAIN_BPS = 2_000n;

/** `reserve` is the Noether USDC the vault holds for new margin. */
export function worthResizing(state: VaultState, rules: Rules, reserve: bigint): string | null {
  // Anything the normal rules want to open comes first: it costs no extra fees.
  if (state.paused || state.markets.some((m) => m.target > m.units)) return null;

  const margin = BigInt(rules.margin_bps);
  const least = (MIN_COLLATERAL * (BPS + margin + BigInt(rules.slippage_bps))) / margin + 10_000_000n;
  const deployable = (state.nav * (BPS - BigInt(rules.buffer_bps))) / BPS;
  // Spot value plus the dollars set aside as margin.
  const committed = (m: VaultState['markets'][number]) => (m.units > 0n ? m.spot_value + m.perp_equity - m.perp_pnl : 0n);
  const total = state.markets.reduce((sum, m) => sum + committed(m), 0n);

  let best: { symbol: string; gain: bigint } | null = null;
  for (const m of state.markets) {
    // A stale rate reads as zero, so this also skips markets that could not reopen.
    if (m.units === 0n || m.rate_bps < rules.enter_rate_bps) continue;
    const left = deployable - (total - committed(m));
    const cap = (deployable * BigInt(m.weight_bps)) / BPS;
    let budget = cap > least ? cap : least;
    if (budget > left) budget = left;
    if (left - budget < least) budget = left;
    const gain = budget - committed(m);
    if (gain <= (state.nav * RESIZE_GAIN_BPS) / BPS) continue;
    // Closing returns the margin, so it counts towards what the new position needs.
    if (reserve + m.perp_equity < (budget * margin) / (BPS + margin)) continue;
    if (!best || gain > best.gain) best = { symbol: m.symbol, gain };
  }
  return best?.symbol ?? null;
}
