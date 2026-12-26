// Explanations live off chain, addressed by their sha256. Only the hash is sealed.
// With PINATA_JWT set they are also pinned to IPFS, so they outlive the server's disk.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { root } from './config.ts';

const dir = `${root}data/notes`;
const gateway = process.env.PINATA_GATEWAY || 'https://gateway.pinata.cloud';
const RETRY_MS = 300_000;
const missed = new Map<string, number>();

/** A small raw file's IPFS address follows from its sha256: CIDv1, raw codec, base32. */
export function cidFor(hex: string): string {
  const bytes = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), Buffer.from(hex, 'hex')]);
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  return `b${bits.match(/.{1,5}/g)!.map((g) => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(g.padEnd(5, '0'), 2)]).join('')}`;
}

const matches = (text: string, hex: string) => createHash('sha256').update(text).digest('hex') === hex;

function keep(hex: string, text: string) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${hex}.txt`, text);
}

async function pin(hex: string, text: string) {
  const form = new FormData();
  form.append('network', 'public');
  form.append('file', new Blob([text], { type: 'text/plain' }), `${hex}.txt`);
  const res = await fetch('https://uploads.pinata.cloud/v3/files', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.PINATA_JWT}` },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Pinata answered ${res.status}`);
  const cid = ((await res.json()) as { data?: { cid?: string } }).data?.cid;
  // Reading back relies on this address, so say if Pinata chose another.
  if (cid !== cidFor(hex)) console.warn(`[notes] pinned as ${cid}, expected ${cidFor(hex)}`);
}

export async function saveNote(text: string): Promise<Buffer> {
  const hash = createHash('sha256').update(text).digest();
  const hex = hash.toString('hex');
  keep(hex, text);
  // A failed pin must not stop a decision, especially a veto.
  if (process.env.PINATA_JWT) await pin(hex, text).catch((e) => console.warn('[notes]', (e as Error).message));
  return hash;
}

export async function getNote(hex: string): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(hex) || /^0+$/.test(hex)) return null;
  const path = `${dir}/${hex}.txt`;
  if (existsSync(path)) return readFileSync(path, 'utf8');
  if (!process.env.PINATA_JWT || Date.now() - (missed.get(hex) ?? 0) < RETRY_MS) return null;
  try {
    const res = await fetch(`${gateway}/ipfs/${cidFor(hex)}`, { signal: AbortSignal.timeout(5_000) });
    const text = res.ok ? await res.text() : '';
    if (matches(text, hex)) {
      keep(hex, text);
      return text;
    }
  } catch {
    // Unreachable gateway: try again later.
  }
  missed.set(hex, Date.now());
  return null;
}
