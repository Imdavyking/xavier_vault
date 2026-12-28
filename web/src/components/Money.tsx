import { useState, type FormEvent } from 'react';
import type { Vault } from '../api.ts';
import { depositWarning, withdrawWarning } from '../checks.ts';
import { amount as show } from '../format.ts';
import * as wallet from '../wallet.ts';
import { Button, Card } from './ui.tsx';

export type Mode = 'deposit' | 'withdraw';

export function Money({ address, balances, vault, busy, onSubmit }: {
  address: string | null; balances?: { usdc: number; xvUsd: number }; vault?: Vault; busy: string;
  onSubmit: (mode: Mode, value: bigint, minimum: bigint) => Promise<boolean>;
}) {
  const query = new URLSearchParams(location.search);
  const [mode, setMode] = useState<Mode>(query.get('action') === 'withdraw' ? 'withdraw' : 'deposit');
  const [text, setText] = useState(query.get('amount') ?? '');
  const deposit = mode === 'deposit';
  const available = deposit ? balances?.usdc : balances?.xvUsd;
  const valid = /^\d{1,12}(\.\d{1,7})?$/.test(text) && Number(text) > 0;
  const quote = valid && vault ? (deposit ? Number(text) / (vault.depositPrice ?? vault.xvUsdPrice) : Number(text) * vault.xvUsdPrice) : 0;
  const tooMuch = valid && available !== undefined && Number(text) > available;

  // Deposits are always open. Withdrawals with positions open unwind them, at a cost.
  const locked = !!vault && wallet.isLocked(vault);
  const early = locked && !deposit;

  const warning = valid && !tooMuch && vault ? (deposit ? depositWarning(vault, Number(text)) : withdrawWarning(vault, Number(text))) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || tooMuch || !vault) return;
    // Accept up to 1% less than the current quote.
    const done = await onSubmit(mode, wallet.toUnits(text), wallet.toUnits((quote * 0.99).toFixed(7)));
    if (done) setText('');
  }

  return (
    <Card>
      <div className="mb-5 grid grid-cols-2 rounded-lg bg-paper p-1" role="tablist">
        {(['deposit', 'withdraw'] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            className="min-h-10 rounded-md text-sm font-semibold text-soft aria-selected:bg-white aria-selected:text-ink aria-selected:shadow-sm"
            onClick={() => { setMode(m); setText(''); }}
          >
            {m === 'deposit' ? 'Deposit' : 'Withdraw'}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex justify-between text-sm">
          <label htmlFor="amount" className="font-semibold">{deposit ? 'You deposit' : 'You withdraw'}</label>
          {available !== undefined && (
            <button type="button" className="text-soft underline" onClick={() => setText(available.toFixed(7))}>
              Use all {show(available)}
            </button>
          )}
        </div>
        <div className="flex items-center rounded-lg border border-line focus-within:border-ink">
          <input
            id="amount"
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
            className="w-full min-w-0 bg-transparent px-3 py-3 font-display text-2xl outline-none"
            value={text}
            onChange={(e) => setText(e.target.value.trim())}
          />
          <span className="px-3 text-sm font-semibold text-soft">{deposit ? 'USDC' : 'xvUSD'}</span>
        </div>
        <p className="flex justify-between text-sm text-soft">
          <span>{early ? 'You receive about, before costs' : 'You receive about'}</span>
          <span>{show(quote)} {deposit ? 'xvUSD' : 'USDC'}</span>
        </p>
        {tooMuch && <p role="alert" className="text-sm text-alert">That is more than you have.</p>}
        {warning && <p role="status" className="text-sm text-alert">{warning}</p>}
        <Button className="w-full" disabled={!address || !valid || tooMuch || !vault || !!busy || (deposit && vault.paused)}>
          {busy === mode ? 'Confirming' : !address ? 'Connect a wallet first' : deposit ? 'Deposit with passkey' : early ? 'Withdraw early with passkey' : 'Withdraw with passkey'}
        </Button>
        {early && (
          <p className="text-sm text-alert">
            Positions are open. Withdrawing closes your share of each one and you pay the trading costs. A small position may have to close completely, which costs more.
          </p>
        )}
        {deposit && vault?.paused && <p className="text-sm text-alert">Deposits are paused. Withdrawals still work.</p>}
        <p className="text-center text-sm text-soft">
          {address ? 'Need USDC? Bring it from another chain below.' : 'No seed phrase and no gas.'}
        </p>
      </form>
    </Card>
  );
}
