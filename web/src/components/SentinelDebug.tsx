// TEMPORARY debug view. Remove this file and its use in App.tsx when done.
import type { SentinelCheck } from '../api.ts';
import { Card, Skeleton } from './ui.tsx';

const fmt = (n: number | null | undefined, digits = 2) => (typeof n === 'number' ? n.toFixed(digits) : 'none');

export function SentinelDebug({ checks, error }: { checks?: SentinelCheck[]; error: string }) {
  return (
    <Card title="Sentinel price check (debug)">
      {!checks && !error && <Skeleton className="h-16" />}
      {error && !checks && <p className="text-sm text-alert">Could not load: {error}</p>}
      {checks?.length === 0 && <p className="text-sm text-soft">No checks recorded yet.</p>}
      <ul className="space-y-4">
        {checks?.map((c) => (
          <li key={c.proposal} className="min-w-0 rounded-lg bg-paper p-3 text-sm">
            <p className="font-bold">
              Proposal {c.proposal} · {c.symbol} · <span className={c.decision === 'veto' ? 'text-alert' : 'text-held'}>{c.decision}</span>
            </p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-soft">On-chain price</dt>
              <dd>${fmt(c.onchainUsd)}</dd>
              <dt className="text-soft">CoinGecko price</dt>
              <dd>${fmt(c.coingeckoUsd)}</dd>
              <dt className="text-soft">Quote age</dt>
              <dd>{c.coingeckoAgeSeconds === null ? 'none' : `${c.coingeckoAgeSeconds}s`}</dd>
              <dt className="text-soft">Fetch error</dt>
              <dd className="break-words">{c.coingeckoError ?? 'none'}</dd>
              <dt className="text-soft">Checked</dt>
              <dd>{new Date(c.checkedAt).toLocaleString()}</dd>
            </dl>
            {c.reasons.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-alert">
                {c.reasons.map((r) => <li key={r} className="break-words">{r}</li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
