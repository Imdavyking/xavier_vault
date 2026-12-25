export interface Config {
  vault: string; rpcUrl: string; passphrase: string; accountWasmHash: string; webauthnVerifier: string; priceMode: string; goldSource: string | null;
}
export interface Market {
  market: string; spotUnits: number; shortUnits: number; priceUsd: number; spotValueUsd: number;
  perpEquityUsd: number; fundingPercentPerYear: number; targetUnits: number;
}
export interface Vault {
  totalValueUsd: number; idleUsd: number; xvUsdSupply: number; xvUsdPrice: number; paused: boolean; markets: Market[];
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
