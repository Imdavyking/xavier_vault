import type { Vault } from '../api.ts';
import { NAMES, amount, usd } from '../format.ts';
import { Card, Skeleton } from './ui.tsx';

/** Each market as a balance: what is held on the left, what is shorted on the right. */
export function Balance({ vault }: { vault?: Vault }) {
  const largest = Math.max(...(vault?.markets.map((m) => Math.max(m.spotUnits, m.shortUnits) * m.priceUsd) ?? []), 1);
  return (
    <Card
      title="Every holding has an equal short"
      aside={
        <p className="flex gap-4 text-sm text-soft">
          <span className="before:mr-1.5 before:inline-block before:size-2.5 before:rounded-sm before:bg-held">Held</span>
          <span className="before:mr-1.5 before:inline-block before:size-2.5 before:rounded-sm before:bg-short">Shorted</span>
        </p>
      }
    >
      {!vault && <Skeleton className="h-40" />}
      <ul className="divide-y divide-line">
        {vault?.markets.map((m) => {
          const held = m.spotUnits * m.priceUsd;
          const sold = m.shortUnits * m.priceUsd;
          const rate = m.fundingPercentPerYear;
          return (
            <li key={m.market} className="py-4 first:pt-0 last:pb-0">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="font-bold">
                  {NAMES[m.market] ?? m.market} <span className="font-sans text-sm font-normal text-soft">{usd(m.priceUsd)}</span>
                </h3>
                <p className={`text-sm ${rate >= 0 ? 'text-held' : 'text-alert'}`}>
                  {rate >= 0 ? `Longs pay ${rate.toFixed(1)}% a year` : `Shorts pay ${(-rate).toFixed(1)}% a year`}
                </p>
              </div>
              <div className="grid grid-cols-2 divide-x-2 divide-ink" aria-hidden="true">
                <div className="flex h-6 justify-end rounded-l-md bg-paper">
                  <div className="rounded-l-md bg-held transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(held / largest) * 100}%` }} />
                </div>
                <div className="flex h-6 rounded-r-md bg-paper">
                  <div className="rounded-r-md bg-short transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(sold / largest) * 100}%` }} />
                </div>
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-4 text-xs text-soft">
                <p className="text-right">{amount(m.spotUnits)} held, {usd(held, 0)}</p>
                <p>{amount(m.shortUnits)} short, {usd(sold, 0)}</p>
              </div>
              <p className="mt-1.5 text-xs text-soft">
                {m.noether
                  ? `Noether on chain: ${m.noether.percentPerYear.toFixed(1)}% a year, at ${new Date(m.noether.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'No Noether rate on chain in the last 2 hours'}
              </p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
