// The idea of the product in one control: move the price and watch the total stay put.
import { useState } from 'react';
import { usd } from '../format.ts';

// A $100 deposit under the vault's rules: 5% kept in dollars, short margin of a third.
const BUFFER = 5;
const HELD = 71.25;
const MARGIN = 23.75;

export function Hedge() {
  const [move, setMove] = useState(8);
  const change = (HELD * move) / 100;
  const held = HELD + change;
  const short = MARGIN - change;
  const thin = short / held < 0.15;
  const rows = [
    { label: 'Bitcoin you hold', value: held, color: 'bg-held' },
    { label: 'Short position', value: short, color: 'bg-short' },
    { label: 'Dollar buffer', value: BUFFER, color: 'bg-soft' },
  ];
  return (
    <figure className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <figcaption className="font-display text-lg font-bold">A $100 deposit when the price moves</figcaption>
      <label className="mt-4 flex items-baseline justify-between text-sm" htmlFor="move">
        <span className="text-soft">Drag the Bitcoin price</span>
        <span className="font-semibold">{move > 0 ? '+' : ''}{move}%</span>
      </label>
      <input id="move" type="range" min={-25} max={25} value={move} onChange={(e) => setMove(Number(e.target.value))} className="w-full accent-ink" />
      <dl className="mt-4 space-y-3">
        {rows.map((r) => (
          <div key={r.label}>
            <div className="flex justify-between text-sm">
              <dt>{r.label}</dt>
              <dd className="font-semibold">{usd(r.value)}</dd>
            </div>
            <div className="mt-1 h-3 rounded bg-paper" aria-hidden="true">
              <div className={`h-3 rounded ${r.color}`} style={{ width: `${Math.max(r.value, 0)}%` }} />
            </div>
          </div>
        ))}
      </dl>
      <p className="mt-5 flex items-baseline justify-between border-t-2 border-ink pt-3">
        <span className="font-semibold">Total</span>
        <span className="font-display text-3xl font-bold">{usd(held + short + BUFFER)}</span>
      </p>
      <p className="mt-2 min-h-10 text-sm text-soft">
        {thin ? 'The short is getting thin here, so the vault would add margin or shrink both sides.' : 'Gains on one side cover losses on the other.'}
        {' '}Fees and funding are left out.
      </p>
    </figure>
  );
}
