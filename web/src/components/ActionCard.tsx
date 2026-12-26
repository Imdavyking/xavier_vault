import { useState, type FormEvent } from 'react';
import type { Action } from '../chat.ts';
import { Button } from './ui.tsx';

const TITLES: Record<Action['action'], string> = {
  deposit: 'Deposit into the vault',
  withdraw: 'Withdraw from the vault',
  send: 'Send',
  enable_private: 'Turn on private xvUSD',
  move_to_private: 'Move to private',
  private_send: 'Send xvUSD privately',
  move_to_public: 'Move to public',
};
const UNITS: Partial<Record<Action['action'], string>> = { deposit: 'USDC', withdraw: 'xvUSD', move_to_private: 'xvUSD', move_to_public: 'xvUSD' };
const field = 'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line bg-white px-3 font-normal outline-none focus:border-ink';

/** What the agent proposed. Built from its fields, never from its wording. */
export function ActionCard({ action, disabled, working, onConfirm, onCancel }: {
  action: Action; disabled: boolean; working: boolean;
  onConfirm: (confirmed: Action) => void; onCancel: () => void;
}) {
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  // The agent never sees a private send's details, so they are typed here.
  const typed = action.action === 'private_send';
  const ready = !typed || (!!to && /^\d{1,12}(\.\d{1,7})?$/.test(amount) && Number(amount) > 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (ready) onConfirm(typed ? { ...action, to, amount } : action);
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-ink p-3 text-sm">
      <p className="font-bold">{TITLES[action.action]}</p>
      {action.amount && (
        <p className="font-display text-2xl break-all">
          {action.amount} <span className="text-sm font-semibold text-soft">{action.asset ?? UNITS[action.action]}</span>
        </p>
      )}
      {action.to && (
        <p>
          To <span className="font-mono text-xs break-all">{action.to}</span>
        </p>
      )}
      {typed && (
        <>
          <label className="block font-semibold">
            Recipient
            <input className={`${field} font-mono text-xs`} placeholder="C…" autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value.trim())} />
          </label>
          <label className="block font-semibold">
            Amount (xvUSD)
            <input className={field} inputMode="decimal" placeholder="0.00" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value.trim())} />
          </label>
          <p className="text-soft">The chat agent does not see these. The amount is hidden on chain; both addresses are public.</p>
        </>
      )}
      {(action.action === 'move_to_private' || action.action === 'move_to_public') && (
        <p className="text-soft">The amount of this step is public on chain.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" disabled={working} onClick={onCancel}>Cancel</Button>
        <Button disabled={!ready || disabled || working}>{working ? 'Working' : 'Confirm'}</Button>
      </div>
    </form>
  );
}
