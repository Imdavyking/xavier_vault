import type { Vault } from '../api.ts';
import { usd } from '../format.ts';
import { Skeleton } from './ui.tsx';

export function Stats({ vault }: { vault?: Vault }) {
  // Funding weighted by the size of each short, over the whole vault (idle dollars earn nothing).
  const yearly = vault && vault.totalValueUsd > 0
    ? vault.markets.reduce((sum, m) => sum + m.shortUnits * m.priceUsd * m.fundingPercentPerYear, 0) / vault.totalValueUsd
    : 0;
  const hedged = vault && vault.totalValueUsd > 0
    ? (vault.markets.reduce((sum, m) => sum + m.spotValueUsd + m.perpEquityUsd, 0) / vault.totalValueUsd) * 100
    : 0;
  const items = [
    ['Vault value', vault && usd(vault.totalValueUsd, 0)],
    ['xvUSD price', vault && usd(vault.xvUsdPrice, 4)],
    ['Testnet funding, yearly', vault && `${yearly.toFixed(1)}%`],
    ['Put to work', vault && `${hedged.toFixed(0)}%`],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="bg-white p-4 sm:p-5">
          <dt className="text-sm text-soft">{label}</dt>
          <dd translate="no" className="mt-1 font-display text-2xl font-bold sm:text-3xl">{value ?? <Skeleton className="h-8 w-24" />}</dd>
        </div>
      ))}
      <p className="col-span-full bg-white px-4 py-2 text-sm text-soft sm:px-5">Testnet funding rates can be far higher than real markets. They are not a return to expect.</p>
    </dl>
  );
}
