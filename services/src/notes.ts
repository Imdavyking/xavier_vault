// Explanations live off chain, addressed by their sha256. Only the hash is sealed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { root } from './config.ts';

const dir = `${root}data/notes`;

export function saveNote(text: string): Buffer {
  const hash = createHash('sha256').update(text).digest();
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${hash.toString('hex')}.txt`, text);
  return hash;
}

export function getNote(hex: string): string | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const path = `${dir}/${hex}.txt`;
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}
