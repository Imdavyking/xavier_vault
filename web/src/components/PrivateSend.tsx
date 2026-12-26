import { useState, type FormEvent } from 'react';
import type { Config } from '../api.ts';
import type { PrivateAsset, PrivateBalance } from '../confidential.ts';
import { amount as show } from '../format.ts';
import { toUnits } from '../wallet.ts';
import { Button } from './ui.tsx';

// Loaded on first use: the proving libraries are large.
const load = () => import('../confidential.ts');
type Wallet = Awaited<ReturnType<Awaited<ReturnType<typeof load>>['open']>>;

const field = 'block min-h-11 w-full min-w-0 rounded-lg border border-line px-3 outline-none focus:border-ink';

export function PrivateSend({ config, asset, busy, run }: {
  config: Config; asset: PrivateAsset; busy: string;
  run: (done: string, action: () => Promise<string | void>) => Promise<boolean>;
}) {
  const [wallet, setWallet] = useState<Wallet>();
  const [balance, setBalance] = useState<PrivateBalance>();
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const valid = /^\d{1,12}(\.\d{1,7})?$/.test(text) && Number(text) > 0;

  /** Runs one step, then refreshes the private balance. */
  const step = (done: string, action: (w: Wallet) => Promise<string | void>) =>
    run(done, async () => {
      const w = wallet ?? (await (await load()).open(config, asset));
      setWallet(w);
      const hash = await action(w);
      setBalance(await w.balance());
      return hash;
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !to) return;
    if (await step(`${asset} sent privately.`, (w) => w.send(to, toUnits(text)))) setText('');
  }

  if (!balance) {
    return (
      <Button className="w-full" disabled={!!busy} onClick={() => void step('Private balance unlocked.', async () => {})}>
        {busy ? 'Working' : `Unlock private ${asset} with passkey`}
      </Button>
    );
  }

  if (!balance.registered) {
    return (
      <div className="space-y-2">
        <Button className="w-full" disabled={!!busy} onClick={() => void step(`Private ${asset} is on.`, (w) => w.register())}>
          {busy ? 'Working' : `Turn on private ${asset}`}
        </Button>
        <p className="text-sm text-soft">Once per wallet. Anyone who sends to you privately needs you to do this first.</p>
      </div>
    );
  }

  const total = Number(balance.spendable + balance.pending) / 1e7;
  const tooMuch = valid && Number(text) > total;
  const blocked = !valid || tooMuch || !!busy;

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm">
        Private balance: <strong>{show(total, 7)} {asset}</strong>
      </p>
      <label className="block text-sm font-semibold">
        Amount
        <input className={`mt-1 ${field}`} inputMode="decimal" placeholder="0.00" autoComplete="off" value={text} onChange={(e) => setText(e.target.value.trim())} />
      </label>
      {tooMuch && <p role="alert" className="text-sm text-alert">That is more than your private balance. Move funds in first.</p>}
      <label className="block text-sm font-semibold">
        Recipient
        <input className={`mt-1 ${field} font-mono text-xs font-normal`} placeholder="C…" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value.trim())} />
      </label>
      <Button className="w-full" disabled={blocked || !to}>
        {busy ? 'Working' : `Send ${asset} privately`}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        {/* Moving in spends the public balance, so the private limit does not apply. */}
        <Button type="button" variant="outline" disabled={!valid || !!busy} onClick={() => void step('Moved to private.', (w) => w.moveIn(toUnits(text)))}>
          Move to private
        </Button>
        <Button type="button" variant="outline" disabled={blocked} onClick={() => void step('Moved to public.', (w) => w.moveOut(toUnits(text)))}>
          Move to public
        </Button>
      </div>
      <p className="text-sm text-soft">
        The amount of a private send is hidden. Both addresses stay public, as do amounts moved in or out. The site operator
        holds an auditor key that can read private amounts.
      </p>
    </form>
  );
}
