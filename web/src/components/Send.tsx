import { useState, type FormEvent } from 'react';
import { amount as show } from '../format.ts';
import type { Config } from '../api.ts';
import type { SendAsset } from '../recipient.ts';
import type { Holdings } from './WalletMenu.tsx';
import { PrivateSend } from './PrivateSend.tsx';
import { Button, Card } from './ui.tsx';

const ASSETS = { XLM: 'xlm', USDC: 'usdc', xvUSD: 'xvUsd' } as const;

export function Send({ config, address, balances, busy, onSend, onPrivate }: {
  config?: Config; address: string | null; balances?: Holdings; busy: string;
  onPrivate: (done: string, action: () => Promise<string | void>) => Promise<boolean>;
  onSend: (asset: SendAsset, to: string, amount: string) => Promise<boolean>;
}) {
  const [asset, setAsset] = useState<SendAsset>('USDC');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [hidden, setHidden] = useState(false);
  // USDC has no confidential wrapper.
  const canHide = !!config?.confidential && !!address && asset !== 'USDC';
  const privately = hidden && canHide;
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
      <div className="space-y-3">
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
        {canHide && (
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" role="switch" className="size-5" checked={hidden} disabled={!!busy} onChange={(e) => setHidden(e.target.checked)} />
            Private: hide the amount
          </label>
        )}
        {privately ? (
          <PrivateSend key={`${address}:${asset}`} config={config!} asset={asset as 'XLM' | 'xvUSD'} busy={busy} run={onPrivate} />
        ) : (
      <form onSubmit={submit} className="space-y-3">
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
        )}
      </div>
    </Card>
  );
}
