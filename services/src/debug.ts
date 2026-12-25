// TEMPORARY debug view: the Sentinel's latest price checks, readable from the web UI.
// Remove this file, the debug route in api.ts, and the SentinelDebug component when done.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { root } from './config.ts';

export interface SentinelCheck {
  proposal: number;
  symbol: string;
  onchainUsd: number;
  coingeckoUsd: number | null;
  coingeckoAgeSeconds: number | null;
  coingeckoError: string | null;
  decision: 'veto' | 'approve';
  reasons: string[];
  checkedAt: string;
}

const file = `${root}data/debug/sentinel.json`;

export function recordCheck(check: SentinelCheck) {
  mkdirSync(dirname(file), { recursive: true });
  const previous: SentinelCheck[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  const next = [check, ...previous.filter((c) => c.proposal !== check.proposal)].slice(0, 20);
  writeFileSync(file, JSON.stringify(next, null, 2));
}

export function readChecks(): SentinelCheck[] {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}
