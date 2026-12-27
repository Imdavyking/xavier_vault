// What the deposit and withdraw box warns about before the user signs. Estimates only:
// the contract decides, and fees and prices move the margin a little.
import type { Vault } from './api.ts';

/** Noether's smallest margin per position, in USDC. */
const MIN_MARGIN = 10;
/** About the least the vault must hold before it can open a position. */
export const MIN_TO_OPEN = 44;

const open = (vault: Vault) => vault.markets.filter((m) => m.shortUnits > 0);
/** The dollars set aside as a position's margin. */
const margin = (m: Vault['markets'][number]) => m.perpEquityUsd - m.perpPnlUsd;

export function depositWarning(vault: Vault, usdc: number): string | null {
  if (open(vault).length) {
    return 'Open positions do not grow when you deposit. Your money earns only if another market opens or a position is resized, so returns may be lower for now.';
  }
  const total = vault.totalValueUsd + usdc;
  if (total >= MIN_TO_OPEN) return null;
  return `The vault would hold about ${total.toFixed(2)} USDC. A position needs about ${MIN_TO_OPEN}, so nothing earns until then.`;
}

export function withdrawWarning(vault: Vault, xvUsd: number): string | null {
  const share = xvUsd / vault.xvUsdSupply;
  const closing = open(vault).filter((m) => m.perpEquityUsd <= 0 || margin(m) * (1 - share) < MIN_MARGIN);
  if (!closing.length) return null;
  // The most that leaves every position above the minimum, rounded down.
  const most = Math.min(...open(vault).map((m) => (m.perpEquityUsd <= 0 ? 0 : vault.xvUsdSupply * (1 - MIN_MARGIN / margin(m)))));
  const keep = Math.floor(Math.max(most, 0) * 100) / 100;
  const names = closing.map((m) => m.market).join(', ');
  return `This would close the whole ${names} position, and you would pay the full cost of closing it. ${
    keep > 0 ? `To keep positions open, withdraw at most about ${keep} xvUSD.` : 'Any withdrawal now would close it.'
  }`;
}
