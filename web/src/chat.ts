// Talks to the chat agent and reads its reply as it streams.
import type { SendAsset } from './recipient.ts';

export interface Action {
  action: 'deposit' | 'withdraw' | 'send' | 'enable_private' | 'move_to_private' | 'private_send' | 'move_to_public';
  amount?: string;
  asset?: SendAsset;
  to?: string;
}
export interface Outcome { status: 'done' | 'cancelled' | 'failed'; error?: string }
export type ChatEvent =
  | { type: 'thread'; id: string }
  | { type: 'token'; text: string }
  | { type: 'action'; action: Action }
  | { type: 'error'; message: string };

export async function streamChat(
  body: { threadId?: string; address?: string; history?: { me: boolean; text: string }[] } & ({ message: string } | { result: Outcome }),
  onEvent: (event: ChatEvent) => void,
) {
  const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    // An event ends with a blank line and may arrive split across reads.
    const events = buffer.split('\n\n');
    buffer = events.pop()!;
    for (const event of events) if (event.startsWith('data: ')) onEvent(JSON.parse(event.slice(6)) as ChatEvent);
  }
}
