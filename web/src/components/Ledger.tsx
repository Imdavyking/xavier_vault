import { useState } from 'react';
import type { Decision } from '../api.ts';
import { NAMES } from '../format.ts';
import { Card, Skeleton } from './ui.tsx';

const KINDS: Record<string, string> = {
  propose: 'Proposed', approve: 'Approved', veto: 'Vetoed', execute: 'Executed', topup: 'Added margin', delever: 'Reduced hedge',
};
const DOT: Record<string, string> = { veto: 'bg-alert', execute: 'bg-held', approve: 'bg-held' };

export function Ledger({ decisions, error }: { decisions?: Decision[]; error: string }) {
  const [vetoesOnly, setVetoesOnly] = useState(false);
  const shown = decisions?.filter((d) => !vetoesOnly || d.kind === 'veto');
  return (
    <Card
      title="Every decision, sealed on chain"
      aside={
        <label className="flex items-center gap-2 text-sm text-soft">
          <input type="checkbox" className="accent-ink" checked={vetoesOnly} onChange={(e) => setVetoesOnly(e.target.checked)} />
          Vetoes only
        </label>
      }
    >
      {!decisions && !error && <Skeleton className="h-24" />}
      {error && !decisions && <p className="text-sm text-alert">Could not load decisions: {error}</p>}
      {shown?.length === 0 && (
        <p className="text-sm text-soft">{vetoesOnly ? 'No vetoes so far.' : 'No decisions yet. The first appears after a deposit.'}</p>
      )}
      <ol className="divide-y divide-line">
        {shown?.map((d) => {
          const ok = d.sealed && (!d.text || d.textMatches);
          return (
            <li key={d.seq} className="flex gap-3 py-4 first:pt-0 last:pb-0">
              <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${DOT[d.kind] ?? 'bg-ink'}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3 className={`font-bold ${d.kind === 'veto' ? 'text-alert' : ''}`}>
                    {KINDS[d.kind] ?? d.kind} {NAMES[d.symbol] ?? d.symbol}
                  </h3>
                  <time className="text-xs text-soft">{new Date(d.at * 1000).toLocaleString()}</time>
                </div>
                <p className="mt-1 text-sm">{d.text ?? (/^0+$/.test(d.note) ? 'Automatic safety action. No written note.' : 'Note unavailable.')}</p>
                <details className="mt-1 text-xs text-soft">
                  <summary className={ok ? 'text-held' : 'text-alert'}>{ok ? 'Seal verified' : 'Seal does not match'}</summary>
                  <p className="mt-1 break-all">Record {d.seq}, note hash {d.note}</p>
                </details>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
