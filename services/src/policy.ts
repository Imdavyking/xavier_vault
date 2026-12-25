// The Sentinel's checks. Pure functions, so they can be tested without a chain.
import type { Proposal, Rules } from './vault.ts';

export interface Evidence {
  proposal: Proposal;
  rules: Rules;
  nav: bigint;
  /** Highest share price seen, and the current one. */
  peakSharePrice: bigint;
  sharePrice: bigint;
  weightBps: number;
  livePrice: bigint;
  /** A price from a source the keeper does not use. Null if unavailable. */
  referencePrice: number | null;
  requireReference: boolean;
  market: { long_size: bigint; short_size: bigint; base_bps: bigint; slope_bps: bigint; cap_bps: bigint };
}

export const LIMITS = { referenceGapBps: 600, moveSinceProposalBps: 75, drawdownBps: 300 };

export function rateAfter(m: Evidence['market'], addShort: bigint): bigint {
  const long = m.long_size;
  const short = m.short_size + addShort;
  if (long + short === 0n) return 0n;
  const rate = m.base_bps + (m.slope_bps * (long - short)) / (long + short);
  return rate > m.cap_bps ? m.cap_bps : rate < -m.cap_bps ? -m.cap_bps : rate;
}

const gapBps = (a: number, b: number) => (Math.abs(a - b) / b) * 10_000;

/** Returns every reason to veto. An empty list means approve. */
export function review(e: Evidence): string[] {
  const reasons: string[] = [];
  const live = Number(e.livePrice) / 1e14;

  if (e.referencePrice !== null) {
    const gap = gapBps(live, e.referencePrice);
    if (gap > LIMITS.referenceGapBps) {
      reasons.push(`The on-chain price is ${(gap / 100).toFixed(2)}% away from an independent source.`);
    }
  } else if (e.requireReference) {
    reasons.push('No independent price is available to check the on-chain price against.');
  }

  const moved = gapBps(live, Number(e.proposal.price) / 1e14);
  if (moved > LIMITS.moveSinceProposalBps) {
    reasons.push(`The price moved ${(moved / 100).toFixed(2)}% since this was proposed.`);
  }

  if (e.peakSharePrice > 0n) {
    const drop = Number(((e.peakSharePrice - e.sharePrice) * 10_000n) / e.peakSharePrice);
    if (drop > LIMITS.drawdownBps) reasons.push(`The share price is ${(drop / 100).toFixed(2)}% below its peak.`);
  }

  const value = (e.proposal.target * e.proposal.price) / 100_000_000_000_000n;
  const cap = (e.nav * BigInt(e.weightBps)) / 10_000n;
  if (value > cap) reasons.push('The position would be larger than this market is allowed to be.');

  const add = e.proposal.target - e.proposal.current;
  const after = rateAfter(e.market, add > 0n ? add : 0n);
  if (after < e.rules.exit_rate_bps) {
    reasons.push('Our own short would push funding below the exit level, so the trade would not pay.');
  }
  return reasons;
}
