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
}

export const LIMITS = { referenceGapBps: 600, moveSinceProposalBps: 75, drawdownBps: 300 };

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

  if (e.proposal.rate_bps < e.rules.enter_rate_bps) {
    reasons.push('Funding is below the level needed to open.');
  }
  return reasons;
}
