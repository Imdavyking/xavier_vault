export interface Config {
  vault: string; desk: string; perp: string; priceFeed: string; usd: { contract: string }; rpcUrl: string; passphrase: string; accountWasmHash: string; webauthnVerifier: string; priceMode: string; goldSource: string | null;
  confidential?: { verifier: string; auditor: string; fromLedger: number; tokens: { xvUSD: string; XLM: string } };
}
export interface Market {
  market: string; spotUnits: number; shortUnits: number; priceUsd: number; spotValueUsd: number;
  perpEquityUsd: number; fundingPercentPerYear: number; targetUnits: number;
}
export interface Vault {
  totalValueUsd: number; idleUsd: number; xvUsdSupply: number; xvUsdPrice: number; paused: boolean; markets: Market[];
}
/** TEMPORARY debug type: one Sentinel price check. */
export interface SentinelCheck {
  proposal: number; symbol: string; onchainUsd: number; coingeckoUsd: number | null;
  coingeckoAgeSeconds: number | null; coingeckoError: string | null; decision: 'veto' | 'approve';
  reasons: string[]; checkedAt: string;
}
export interface Decision {
  seq: number; kind: string; symbol: string; proposal: number; at: number; note: string;
  text: string | null; sealed: boolean; textMatches: boolean;
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, body === undefined
    ? undefined
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}
