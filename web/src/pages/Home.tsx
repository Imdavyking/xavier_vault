import { useState } from 'react';
import type { Vault } from '../api.ts';
import { Hedge } from '../components/Hedge.tsx';
import { LinkButton, SiteFooter, SiteHeader } from '../components/Site.tsx';
import { usd } from '../format.ts';
import { usePolled } from '../usePolled.ts';

/** Share of a deposit that is hedged: 95% deployed, with a third of each hedge set aside as margin. */
const HEDGED = 0.95 / (1 + 0.3333);

const STEPS = [
  ['Deposit USDC', 'Sign in with a passkey, such as your fingerprint or face. There is no seed phrase to write down and no network fee to pay. You receive xvUSD, your share of the vault.'],
  ['The vault hedges it', 'It buys gold and stock tokens and opens a short of exactly the same size, so price moves cancel out.'],
  ['Funding comes in', 'When more traders are long with leverage than short, they pay a fee to keep those bets open. The vault’s short collects it.'],
  ['Withdraw when you like', 'One transaction closes your share of every position and returns USDC. There is no lock-up.'],
];

const SAFEGUARDS = [
  ['Agents cannot choose trade sizes', 'The contract works them out from published rules.'],
  ['A second agent must agree', 'The Sentinel checks any trade that adds risk against its own price source, and can veto it or pause the vault.'],
  ['No agent can take your money', 'Neither the Strategist nor the Sentinel has a way to move funds out.'],
  ['Every decision is on the record', 'Each one is sealed into a chain of hashes on Stellar, with an explanation in plain English.'],
];

const RISKS = [
  ['Funding can turn negative', 'Then the short pays instead of earning. The vault closes positions, but can lose money first.'],
  ['Smart contracts can fail', 'This code has not been audited.'],
  ['It depends on prices', 'Stock prices come from a single publisher that this project runs. A wrong price can cost depositors.'],
  ['The market may not pay out', 'The perpetual market is our own. If its pool runs short, positions cannot close.'],
];

function Calculator() {
  const [deposit, setDeposit] = useState('1000');
  const [rate, setRate] = useState(10);
  const amount = Math.max(Number(deposit) || 0, 0);
  const yearly = amount * HEDGED * (rate / 100);
  return (
    <div className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <label htmlFor="deposit" className="text-sm text-soft">If you deposit (USDC)</label>
      <input
        id="deposit"
        inputMode="decimal"
        value={deposit}
        onChange={(e) => setDeposit(e.target.value.replace(/[^\d.]/g, '').slice(0, 12))}
        className="mt-1 w-full rounded-lg border border-line px-3 py-3 font-display text-2xl outline-none focus:border-ink"
      />
      <label htmlFor="rate" className="mt-4 flex justify-between text-sm">
        <span className="text-soft">and funding averages</span>
        <span className="font-semibold">{rate}% a year</span>
      </label>
      <input id="rate" type="range" min={-10} max={30} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="w-full accent-ink" />
      <p className="mt-4 text-sm text-soft">a year would come to about</p>
      <p className={`font-display text-4xl font-bold ${yearly < 0 ? 'text-alert' : 'text-held'}`}>{usd(yearly)}</p>
      <p className="mt-3 text-sm text-soft">
        An illustration, not a forecast. About {Math.round(HEDGED * 100)}% of a deposit is hedged and earns funding. Trading fees come out of this.
      </p>
    </div>
  );
}

export function Home() {
  const { data: vault } = usePolled<Vault>('vault', 30);
  return (
    <>
      <SiteHeader />
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:py-20 lg:grid-cols-[minmax(0,1fr)_26rem]">
          <div>
            <h1 className="max-w-xl text-4xl font-bold tracking-tight text-balance sm:text-6xl">
              Earn what leveraged traders pay, without betting on price.
            </h1>
            <p className="mt-5 max-w-lg text-lg text-soft">
              Put dollars in. Xavier holds gold and stock tokens, shorts the same amount, and keeps the funding.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <LinkButton href="/app">Try it on testnet</LinkButton>
              <LinkButton href="/docs" variant="outline">Read how it works</LinkButton>
            </div>
            {vault && (
              <p className="mt-6 text-sm text-soft">
                In the vault now: {usd(vault.totalValueUsd)} of test USDC. One xvUSD is {usd(vault.xvUsdPrice, 4)}.
              </p>
            )}
          </div>
          <Hedge />
        </section>

        <section className="border-y border-line bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14">
            <h2 className="text-3xl font-bold">How your money moves</h2>
            <ol className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([title, body], i) => (
                <li key={title} className="border-t-2 border-ink pt-4">
                  <span className="font-display text-sm font-bold text-soft">{i + 1}</span>
                  <h3 className="mt-1 text-xl font-bold">{title}</h3>
                  <p className="mt-2 text-soft">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl items-start gap-10 px-4 py-14 lg:grid-cols-2">
          <div>
            <h2 className="text-3xl font-bold">What it could earn</h2>
            <p className="mt-3 max-w-md text-soft">
              The return comes from one place: funding. It rises when more people want leverage and falls, or reverses, when they do not.
            </p>
          </div>
          <Calculator />
        </section>

        <section className="border-y border-line bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14">
            <h2 className="text-3xl font-bold">What keeps it in line</h2>
            <dl className="mt-6 divide-y divide-line">
              {SAFEGUARDS.map(([term, detail]) => (
                <div key={term} className="grid gap-1 py-4 sm:grid-cols-[18rem_1fr] sm:gap-8">
                  <dt className="font-bold">{term}</dt>
                  <dd className="text-soft">{detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="risks" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
          <h2 className="text-3xl font-bold">What can go wrong</h2>
          <dl className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {RISKS.map(([term, detail]) => (
              <div key={term} className="border-l-4 border-alert pl-4">
                <dt className="font-bold">{term}</dt>
                <dd className="mt-1 text-soft">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-12 lg:flex-row lg:items-center">
            <div>
              <h2 className="text-3xl font-bold">Ask it anything, or connect your own AI</h2>
              <p className="mt-2 max-w-xl text-white/75">
                Agents can buy vault reports with x402, and an MCP server lets your assistant prepare a deposit. You are the one who signs.
              </p>
            </div>
            <LinkButton href="/docs#agents" variant="light">Developer docs</LinkButton>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
