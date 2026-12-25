// Price sources. "live" (default) reads public quote endpoints: one for the keeper,
// another for the Sentinel. "sim" walks around a seed price so a demo works offline.
import { env } from './config.ts';

export const MARKETS = [
  { symbol: 'XAU', name: 'Gold', seed: 4000, yahoo: 'GC=F', stooq: 'gc.f', weightBps: 4000 },
  { symbol: 'SPY', name: 'S&P 500 ETF', seed: 650, yahoo: 'SPY', stooq: 'spy.us', weightBps: 3000 },
  { symbol: 'AAPL', name: 'Apple', seed: 250, yahoo: 'AAPL', stooq: 'aapl.us', weightBps: 3000 },
];

const find = (symbol: string) => {
  const market = MARKETS.find((m) => m.symbol === symbol);
  if (!market) throw new Error(`unknown market ${symbol}`);
  return market;
};

async function getText(url: string) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

export async function keeperPrice(symbol: string, last: number | null): Promise<number> {
  const market = find(symbol);
  if (env.priceMode === 'sim') {
    return (last ?? market.seed) * (1 + (Math.random() - 0.5) * 0.001);
  }
  try {
    const body = await getText(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(market.yahoo)}`);
    const value = Number(JSON.parse(body).chart.result[0].meta.regularMarketPrice);
    if (Number.isFinite(value) && value > 0) return value;
    throw new Error('no price in response');
  } catch (error) {
    console.warn(`price for ${symbol} unavailable, keeping last value:`, (error as Error).message);
    return last ?? market.seed;
  }
}

export async function referencePrice(symbol: string): Promise<number | null> {
  if (env.priceMode === 'sim') return null;
  try {
    const csv = await getText(`https://stooq.com/q/l/?s=${find(symbol).stooq}&f=sd2t2ohlcv&h&e=csv`);
    const value = Number(csv.trim().split('\n')[1].split(',')[6]);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export const toFeed = (value: number) => BigInt(Math.round(value * 1e6)) * 100_000_000n;
