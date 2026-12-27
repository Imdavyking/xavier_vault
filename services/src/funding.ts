// Noether's funding rates, from the `funding_applied` events its market emits hourly.
// Its contracts have no call that returns the rate. These are read through Noether's
// public API, so they are only as trustworthy as that API.
import { read } from './chain.ts';
import { deployments, env } from './config.ts';

export interface FundingEvent {
  contractId: string;
  ledgerCloseTs: number;
  payload: { asset?: string; fundingRate?: string };
}

/** Funding is applied hourly, so anything older than this means updates have stopped. */
export const MAX_RATE_AGE = 2 * 3600;

/**
 * Turns events into annual basis points per market, taking the newest for each.
 * Noether's rate is per hour, scaled by 10^7: 5000 means 0.05% an hour.
 * Positive means longs pay shorts.
 */
export function parseRates(events: FundingEvent[], market: string, now: number): Map<string, bigint> {
  const rates = new Map<string, bigint>();
  const seen = new Set<string>();
  for (const e of [...events].sort((a, b) => b.ledgerCloseTs - a.ledgerCloseTs)) {
    const { asset, fundingRate } = e.payload;
    if (e.contractId !== market || !asset || seen.has(asset)) continue;
    seen.add(asset);
    if (now - e.ledgerCloseTs > MAX_RATE_AGE || !/^-?\d{1,9}$/.test(fundingRate ?? '')) continue;
    rates.set(asset, (BigInt(fundingRate!) * 8760n) / 1000n);
  }
  return rates;
}

export async function fundingRates(): Promise<Map<string, bigint>> {
  const market = await read<string>(deployments().router, 'get_market');
  const response = await fetch(`${env.noetherApi}/v1/events?topic=funding_applied&limit=100`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Noether API answered ${response.status}`);
  const { events } = (await response.json()) as { events: FundingEvent[] };
  return parseRates(events, market, Math.floor(Date.now() / 1000));
}
