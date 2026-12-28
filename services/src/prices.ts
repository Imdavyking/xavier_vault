// On-chain prices come from the price feed's three oracles; nothing here publishes one.
// This is the Sentinel's own check against a source neither oracle call depends on.
export const MARKETS = [
  { symbol: 'BTC', name: 'Bitcoin', coingecko: 'bitcoin', weightBps: 4000 },
  { symbol: 'ETH', name: 'Ethereum', coingecko: 'ethereum', weightBps: 4000 },
  { symbol: 'XLM', name: 'Stellar Lumens', coingecko: 'stellar', weightBps: 4000 },
];

const find = (symbol: string) => {
  const market = MARKETS.find((m) => m.symbol === symbol);
  if (!market) throw new Error(`unknown market ${symbol}`);
  return market;
};

async function getText(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', ...headers }, signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

/** TEMPORARY: last CoinGecko result per market, shown in the debug view. */
export const lastQuotes = new Map<string, { usd: number | null; ageSeconds: number | null; error: string | null }>();

/** CoinGecko quotes older than this do not count as a check. */
const MAX_AGE_SECONDS = 15 * 60;
const CACHE_MS = 60_000;

type Quotes = Record<string, { usd?: number; last_updated_at?: number }>;
let cache: { at: number; quotes: Promise<Quotes> } | null = null;

/** One request covers every market, which keeps us inside CoinGecko's rate limit. */
function quotes(): Promise<Quotes> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.quotes;
  const ids = MARKETS.map((m) => m.coingecko).join(',');
  const key = process.env.COINGECKO_API_KEY;
  const request = getText(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_last_updated_at=true`,
    key ? { 'x-cg-demo-api-key': key } : {},
  ).then((body) => JSON.parse(body) as Quotes);
  cache = { at: Date.now(), quotes: request };
  request.catch(() => (cache = null));
  return request;
}

/** The Sentinel's source: the price of a token backed by the same asset. */
export async function referencePrice(symbol: string): Promise<number | null> {
  try {
    const quote = (await quotes())[find(symbol).coingecko];
    const value = Number(quote?.usd);
    const age = Date.now() / 1000 - Number(quote?.last_updated_at);
    console.log(`[debug] CoinGecko ${symbol} (${find(symbol).coingecko}): usd=${quote?.usd} age=${Math.round(age)}s`);
    lastQuotes.set(symbol, { usd: Number.isFinite(value) ? value : null, ageSeconds: Math.round(age), error: null });
    return Number.isFinite(value) && value > 0 && age <= MAX_AGE_SECONDS ? value : null;
  } catch (error) {
    console.warn(`reference price for ${symbol} unavailable:`, (error as Error).message);
    lastQuotes.set(symbol, { usd: null, ageSeconds: null, error: (error as Error).message });
    return null;
  }
}

export const toFeed = (value: number) => BigInt(Math.round(value * 1e6)) * 100_000_000n;
