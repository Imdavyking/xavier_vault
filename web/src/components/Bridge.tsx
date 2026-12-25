import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Button, Card } from './ui.tsx';

const SOURCES = [
  { domain: 6, name: 'Base Sepolia' },
  { domain: 0, name: 'Ethereum Sepolia' },
  { domain: 3, name: 'Arbitrum Sepolia' },
  { domain: 5, name: 'Solana Devnet' },
];
const KEY = 'xavier:transfer';
interface Pending { domain: number; txHash: string }

// The burn can't be undone, so remember it across reloads. Storage may be unavailable.
function load(): Pending | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}
function save(p: Pending | null) {
  try { p ? localStorage.setItem(KEY, JSON.stringify(p)) : localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function Bridge({ address, onArrived }: { address: string | null; onArrived: () => void }) {
  const [domain, setDomain] = useState(6);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<Pending | null>(load);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!pending) return;
    let timer: number;
    let live = true;
    const check = async () => {
      try {
        const progress = await api<{ state: string }>('cctp/complete', pending);
        if (!live) return;
        if (progress.state === 'done') {
          save(null);
          setPending(null);
          setNote('Your USDC arrived on Stellar. You can deposit it now.');
          onArrived();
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

  async function send(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setNote(domain === 5 ? 'Approve the request in your Solana wallet.' : 'Approve both requests in your wallet.');
    try {
      const txHash = domain === 5
        ? await (await import('../bridge-solana.ts')).burnSolana(text, address!)
        : await (await import('../bridge.ts')).burn(domain, text, address!);
      const next = { domain, txHash };
      save(next);
      setPending(next);
      setText('');
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  const valid = /^\d{1,9}(\.\d{1,6})?$/.test(text) && Number(text) > 0;

  return (
    <Card title="Bring USDC from another chain">
      <form onSubmit={send} className="space-y-3">
        <select
          aria-label="Source chain"
          className="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm"
          value={domain}
          onChange={(e) => setDomain(Number(e.target.value))}
        >
          {SOURCES.map((s) => <option key={s.domain} value={s.domain}>{s.name}</option>)}
        </select>
        <input
          aria-label="USDC amount"
          inputMode="decimal"
          placeholder="USDC amount"
          className="w-full rounded-lg border border-line px-3 py-3 outline-none focus:border-ink"
          value={text}
          onChange={(e) => setText(e.target.value.trim())}
        />
        <Button className="w-full" disabled={!address || !valid || sending || !!pending}>
          {sending ? 'Confirm in your wallet' : pending ? 'Transfer in progress' : !address ? 'Connect a passkey wallet first' : 'Send to Stellar'}
        </Button>
      </form>
      {note && <p role="status" className="mt-3 break-words text-sm text-soft">{note}</p>}
      <p className="mt-3 text-sm text-soft">Testnet only. Circle CCTP moves native USDC from Ethereum, Base, Arbitrum or Solana to your passkey wallet.</p>
    </Card>
  );
}
