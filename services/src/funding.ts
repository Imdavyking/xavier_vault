// Noether's funding rates, from the `funding_applied` events its market emits, read from
// Stellar RPC. Its contracts have no call that returns the rate.
import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { read, server, sym } from './chain.ts';
import { deployments } from './config.ts';

export interface FundingEvent {
  contractId: string;
  ledgerCloseTs: number;
  payload: { asset?: string; fundingRate?: string };
}

/** Funding is applied hourly, so anything older than this means updates have stopped. */
/** Annual basis points, and when Noether applied it (seconds). */
export interface Funding {
  bps: bigint;
  at: number;
}

export const MAX_RATE_AGE = 2 * 3600;

/** Enough ledgers to cover MAX_RATE_AGE at about five seconds each, with room to spare. */
const LOOKBACK_LEDGERS = 1800;

/** The event's value is (asset, hourly rate, ...). */
export function decodeEvent(contractId: string, closedAt: string, value: xdr.ScVal): FundingEvent {
  const [asset, rate] = scValToNative(value) as [string, bigint];
  return { contractId, ledgerCloseTs: Math.floor(Date.parse(closedAt) / 1000), payload: { asset, fundingRate: String(rate) } };
}

/**
 * Turns events into annual basis points per market, taking the newest for each.
 * Noether's rate is per hour, scaled by 10^7: 5000 means 0.05% an hour.
 * Positive means longs pay shorts.
 */
export function parseFunding(events: FundingEvent[], market: string, now: number): Map<string, Funding> {
  const rates = new Map<string, Funding>();
  const seen = new Set<string>();
  for (const e of [...events].sort((a, b) => b.ledgerCloseTs - a.ledgerCloseTs)) {
    const { asset, fundingRate } = e.payload;
    if (e.contractId !== market || !asset || seen.has(asset)) continue;
    seen.add(asset);
    if (now - e.ledgerCloseTs > MAX_RATE_AGE || !/^-?\d{1,9}$/.test(fundingRate ?? '')) continue;
    rates.set(asset, { bps: (BigInt(fundingRate!) * 8760n) / 1000n, at: e.ledgerCloseTs });
  }
  return rates;
}

export const parseRates = (events: FundingEvent[], market: string, now: number): Map<string, bigint> =>
  new Map([...parseFunding(events, market, now)].map(([asset, f]) => [asset, f.bps]));

export async function latestFunding(): Promise<Map<string, Funding>> {
  const market = await read<string>(deployments().router, 'get_market');
  const { sequence } = await server.getLatestLedger();
  const { events } = await server.getEvents({
    startLedger: sequence - LOOKBACK_LEDGERS,
    filters: [{ type: 'contract', contractIds: [market], topics: [[sym('funding_applied').toXDR('base64')]] }],
    limit: 1000,
  });
  return parseFunding(
    events.map((e) => decodeEvent(market, e.ledgerClosedAt, e.value)),
    market,
    Math.floor(Date.now() / 1000),
  );
}

export async function fundingRates(): Promise<Map<string, bigint>> {
  return new Map([...(await latestFunding())].map(([asset, f]) => [asset, f.bps]));
}
