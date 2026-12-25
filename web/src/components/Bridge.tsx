import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { short } from '../format.ts';
import { addressProblem, assertCanReceive } from '../recipient.ts';
import { Button, Card } from './ui.tsx';

const SOLANA = 5;
const SOURCES = [
  { domain: 6, name: 'Base Sepolia' },
  { domain: 0, name: 'Ethereum Sepolia' },
  { domain: 3, name: 'Arbitrum Sepolia' },
  { domain: SOLANA, name: 'Solana Devnet' },
];
const KEY = 'xavier:transfer';
interface Pending { domain: number; txHash: string; recipient?: string }
interface Holdings { usdc: string; native: string; symbol: string }

// The burn can't be undone, so remember it across reloads. Storage may be unavailable.
function load(): Pending | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}
function save(p: Pending | null) {
  try { p ? localStorage.setItem(KEY, JSON.stringify(p)) : localStorage.removeItem(KEY); } catch { /* ignore */ }
}

// The chain libraries are large, so load them only when used.
const evm = () => import('../bridge.ts');
const solana = () => import('../bridge-solana.ts');

const shown = (value: string) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 6 });

export function Bridge({ address, onArrived, onCopy }: {
  address: string | null; onArrived: () => void; onCopy: (value: string) => void;
}) {
  const [domain, setDomain] = useState(6);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending | null>(load);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');

  const [other, setOther] = useState(false);
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);

  const [accounts, setAccounts] = useState<{ evm?: string; solana?: string }>({});
  const [holdings, setHoldings] = useState<{ key: string; value: Holdings }>();
  const [balanceError, setBalanceError] = useState('');

  const isSolana = domain === SOLANA;
  const account = isSolana ? accounts.solana : accounts.evm;
  const key = `${domain}:${account}`;
  // Never show balances read for another chain or account.
  const balance = holdings?.key === key ? holdings.value : undefined;

  const manual = !address || other;
  const recipient = manual ? typed : address;
  const problem = manual && typed ? addressProblem(typed) : null;
  const recipientReady = !!recipient && !problem && (!manual || checked);

  const valid = /^\d{1,9}(\.\d{1,6})?$/.test(text) && Number(text) > 0;
  const tooMuch = valid && !!balance && Number(text) > Number(balance.usdc);
  const noGas = !!balance && Number(balance.native) === 0;

  const refresh = useCallback(async () => {
    if (!account) return;
    try {
      const value = domain === SOLANA
        ? await (await solana()).solanaBalances(account)
        : await (await evm()).evmBalances(domain, account);
      setHoldings({ key: `${domain}:${account}`, value });
      setBalanceError('');
    } catch {
      setBalanceError('Could not read balances. Retrying.');
    }
  }, [domain, account]);

  useEffect(() => {
    setBalanceError('');
    void refresh();
    const id = window.setInterval(refresh, 15_000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!accounts.evm) return;
    let stop = () => {};
    let live = true;
    void evm().then((m) => {
      if (live) stop = m.watchEvmAccount((next) => setAccounts((a) => ({ ...a, evm: next ?? undefined })));
    });
    return () => { live = false; stop(); };
  }, [accounts.evm]);

  useEffect(() => {
    if (!pending) return;
    let timer: number;
    let live = true;
    const check = async () => {
      try {
        const progress = await api<{ state: string }>('cctp/complete', { domain: pending.domain, txHash: pending.txHash });
        if (!live) return;
        if (progress.state === 'done') {
          save(null);
          setPending(null);
          setNote(`Your USDC arrived on Stellar${pending.recipient ? ` at ${short(pending.recipient)}` : ''}.`);
          onArrived();
          void refresh();
          return;
        }
        setNote('Waiting for Circle to confirm the transfer.');
      } catch (e) {
        if (live) setNote(`${(e as Error).message} Retrying.`);
      }
      if (live) timer = window.setTimeout(check, 5000);
    };
    void check();
    return () => { live = false; clearTimeout(timer); };
  }, [pending]);

  async function connect() {
    setNote('');
    try {
      if (isSolana) {
        const found = await (await solana()).connectSolana();
        setAccounts((a) => ({ ...a, solana: found }));
      } else {
        const found = await (await evm()).connectEvm();
        setAccounts((a) => ({ ...a, evm: found }));
      }
    } catch (e) {
      setNote((e as Error).message);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!recipient || !recipientReady || !valid || tooMuch) return;
    setSending(true);
    try {
      if (manual) {
        setNote('Checking the Stellar address.');
        await assertCanReceive(recipient);
      }
      setNote(isSolana ? 'Approve the request in your Solana wallet.' : 'Approve both requests in your wallet.');
      const txHash = isSolana
        ? await (await solana()).burnSolana(text, recipient)
        : await (await evm()).burn(domain, text, recipient);
      const next = { domain, txHash, recipient };
      save(next);
      setPending(next);
      setText('');
      void refresh();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  const label = sending ? 'Confirm in your wallet'
    : pending ? 'Transfer in progress'
    : !recipient ? 'Enter your Stellar address'
    : tooMuch ? 'Not enough USDC'
    : 'Send to Stellar';

  return (
    <Card title="Bring USDC from another chain">
      <form onSubmit={send} className="space-y-3">
        <select
          aria-label="Source chain"
          className="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
          value={domain}
          disabled={sending}
          onChange={(e) => { setDomain(Number(e.target.value)); setNote(''); }}
        >
          {SOURCES.map((s) => <option key={s.domain} value={s.domain}>{s.name}</option>)}
        </select>

        {account ? (
          <div className="rounded-lg bg-paper p-3 text-sm">
            <div className="flex justify-between gap-2 text-soft">
              <button
                type="button"
                className="font-mono"
                title="Copy wallet address"
                onClick={() => onCopy(account)}
              >
                {short(account)} <span className="font-sans underline">Copy</span>
              </button>
              <button type="button" className="underline" onClick={() => void refresh()}>Refresh</button>
            </div>
            <dl className="mt-2 space-y-1">
              <div className="flex justify-between gap-2">
                <dt>USDC</dt>
                <dd className="font-semibold">{balance ? shown(balance.usdc) : '…'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>{balance?.symbol ?? (isSolana ? 'SOL' : 'ETH')}</dt>
                <dd className="font-semibold">{balance ? shown(balance.native) : '…'}</dd>
              </div>
            </dl>
            <p className="mt-2 text-soft">
              To fund it, copy the address and get test{' '}
              <a className="underline" href="https://faucet.circle.com" target="_blank" rel="noreferrer">USDC</a>
              {isSolana && (
                <>
                  {' '}and{' '}
                  <a className="underline" href="https://faucet.solana.com" target="_blank" rel="noreferrer">SOL</a>
                </>
              )}
              {!isSolana && ', plus test ETH for fees'}.
            </p>
            {noGas && <p className="mt-2 text-alert">You need some {balance.symbol} to pay the network fee.</p>}
            {balanceError && <p className="mt-2 text-alert">{balanceError}</p>}
          </div>
        ) : (
          <Button type="button" variant="outline" className="w-full" onClick={() => void connect()}>
            Connect {isSolana ? 'Solana' : 'EVM'} wallet to see balances
          </Button>
        )}

        <div className="flex items-center rounded-lg border border-line focus-within:border-ink">
          <input
            aria-label="USDC amount"
            inputMode="decimal"
            placeholder="USDC amount"
            className="w-full min-w-0 bg-transparent px-3 py-3 outline-none"
            value={text}
            onChange={(e) => setText(e.target.value.trim())}
          />
          {balance && Number(balance.usdc) > 0 && (
            <button type="button" className="px-3 text-sm text-soft underline" onClick={() => setText(balance.usdc)}>
              Max
            </button>
          )}
        </div>

        {manual ? (
          <div className="space-y-2">
            <label htmlFor="recipient" className="block text-sm font-semibold">Send to this Stellar address</label>
            <input
              id="recipient"
              placeholder="C… or G…"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="w-full rounded-lg border border-line px-3 py-3 font-mono text-sm outline-none focus:border-ink"
              value={typed}
              onChange={(e) => { setTyped(e.target.value.trim().toUpperCase()); setChecked(false); }}
            />
            {problem && <p role="alert" className="text-sm text-alert">{problem}</p>}
            {typed && !problem && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                <span>I checked this address. USDC sent to the wrong one can't be recovered.</span>
              </label>
            )}
            {!address && (
              <p className="text-sm text-soft">
                Passkeys may not work inside a wallet app's browser. Create your wallet in Chrome or Safari, tap its
                address at the top to copy it, and paste it here. Deposit from Chrome or Safari afterwards.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-soft">Sending to your passkey wallet, {short(address)}.</p>
        )}
        {address && (
          <button
            type="button"
            className="text-sm text-soft underline"
            onClick={() => { setOther((o) => !o); setChecked(false); }}
          >
            {other ? 'Send to my passkey wallet' : 'Send to a different address'}
          </button>
        )}

        <Button className="w-full" disabled={!recipientReady || !valid || tooMuch || sending || !!pending}>
          {label}
        </Button>
      </form>
      {note && <p role="status" className="mt-3 break-words text-sm text-soft">{note}</p>}
      {pending && <p className="mt-2 break-all text-xs text-soft">Source transaction: {pending.txHash}</p>}
      <p className="mt-3 text-sm text-soft">Testnet only. Circle CCTP moves native USDC from Ethereum, Base, Arbitrum or Solana to Stellar.</p>
    </Card>
  );
}
