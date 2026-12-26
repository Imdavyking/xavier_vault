import { useState, type FormEvent } from 'react';
import { amount as show } from '../format.ts';
import type { SendAsset } from '../recipient.ts';
import type { Holdings } from './WalletMenu.tsx';
import { Button, Card } from './ui.tsx';

const ASSETS = { XLM: 'xlm', USDC: 'usdc', xvUSD: 'xvUsd' } as const;

export function Send({ address, balances, busy, onSend }: {
  address: string | null; balances?: Holdings; busy: string;
  onSend: (asset: SendAsset, to: string, amount: string) => Promise<boolean>;
}) {
  const [asset, setAsset] = useState<SendAsset>('USDC');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const available = balances?.[ASSETS[asset]];
  const valid = /^\d{1,12}(\.\d{1,7})?$/.test(text) && Number(text) > 0;
  const tooMuch = valid && available !== undefined && Number(text) > available;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || tooMuch || !to) return;
    if (await onSend(asset, to, text)) setText('');
  }

  return (
    <Card title="Send to another address">
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm font-semibold">
          Asset
          <select
            className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-white px-3"
            value={asset}
            onChange={(e) => { setAsset(e.target.value as SendAsset); setText(''); }}
          >
            {Object.keys(ASSETS).map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Recipient
          <input
            placeholder="G… or C…"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line px-3 font-mono text-xs font-normal outline-none focus:border-ink"
            value={to}
            onChange={(e) => setTo(e.target.value.trim())}
          />
        </label>
        <div className="flex justify-between text-sm">
          <label htmlFor="send-amount" className="font-semibold">Amount</label>
          {available !== undefined && (
            <button type="button" className="text-soft underline" onClick={() => setText(available.toFixed(7))}>
              Use all {show(available, 7)}
            </button>
          )}
        </div>
        <input
          id="send-amount"
          inputMode="decimal"
          placeholder="0.00"
          autoComplete="off"
          className="block min-h-11 w-full min-w-0 rounded-lg border border-line px-3 outline-none focus:border-ink"
          value={text}
          onChange={(e) => setText(e.target.value.trim())}
        />
        {tooMuch && <p role="alert" className="text-sm text-alert">That is more than you have.</p>}
        <Button className="w-full" disabled={!address || !to || !valid || tooMuch || !!busy}>
          {busy === 'send' ? 'Confirming' : !address ? 'Connect a wallet first' : `Send ${asset} with passkey`}
        </Button>
        <p className="text-center text-sm text-soft">Check the address. A send cannot be undone.</p>
      </form>
    </Card>
  );
}
