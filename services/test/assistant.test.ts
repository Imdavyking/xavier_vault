// The chat agent against a scripted model: it streams, pauses for approval and resumes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { AIMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import type { ChatEvent, ChatInput } from '../src/assistant.ts';

const { createAssistant, toAction } = await import('../src/assistant.ts');

const wallet = StrKey.encodeContract(Buffer.alloc(32, 1));
const friend = Keypair.random().publicKey();

/** A stand-in model server that streams the replies in order and records the requests. */
function scripted(replies: AIMessage[]) {
  const seen: { role: string; content: string }[][] = [];
  const serve = async (_url: unknown, init?: RequestInit) => {
    const reply = replies[seen.length]!;
    seen.push(JSON.parse(String(init!.body)).messages);
    const words = String(reply.content).match(/\S+\s*/g) ?? [];
    const deltas: object[] = words.map((content) => ({ content }));
    reply.tool_calls?.forEach((t, index) => deltas.push({
      tool_calls: [{ index, id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args) } }],
    }));
    const frames = [{ role: 'assistant', content: '' }, ...deltas].map((delta) => ({ id: `r${seen.length}`, object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: null }] }));
    frames.push({ ...frames[0]!, choices: [{ index: 0, delta: {} as any, finish_reason: (reply.tool_calls?.length ? 'tool_calls' : 'stop') as any }] });
    const body = [...frames.map((f) => `data: ${JSON.stringify(f)}\n\n`), 'data: [DONE]\n\n'].join('');
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  };
  const model = new ChatOpenAI({ model: 'm', apiKey: 'k', streaming: true, maxRetries: 0, configuration: { fetch: serve as typeof fetch } });
  return { chat: createAssistant(model), seen };
}

const call = (args: object, id = 'c1') =>
  new AIMessage({ content: '', tool_calls: [{ id, name: 'propose_action', args: args as any }] });

async function collect(events: AsyncGenerator<ChatEvent>) {
  const all: ChatEvent[] = [];
  for await (const e of events) all.push(e);
  return {
    all,
    id: all.find((e) => e.type === 'thread')?.id,
    text: all.map((e) => (e.type === 'token' ? e.text : '')).join(''),
    action: all.find((e) => e.type === 'action')?.action,
  };
}

test('pauses on a send until the user answers, then continues', async () => {
  const { chat, seen } = scripted([
    call({ action: 'send', amount: '5', asset: 'USDC', to: friend }),
    new AIMessage('Sent it for you.'),
  ]);
  const first = await collect(chat({ address: wallet, message: 'send 5 USDC' }));
  assert.deepEqual(first.action, { action: 'send', amount: '5', asset: 'USDC', to: friend });
  assert.equal(seen.length, 1, 'the model is not called again before approval');

  const second = await collect(chat({ address: wallet, threadId: first.id, result: { status: 'done' } }));
  assert.equal(second.text, 'Sent it for you.');
  assert.ok(second.all.filter((e) => e.type === 'token').length > 1, 'the reply arrives in pieces');
  assert.equal(second.action, undefined);
  assert.match(String(seen[1]!.at(-1)!.content), /"status": "done"/);
});

test('another wallet cannot resume the chat', async () => {
  const { chat, seen } = scripted([call({ action: 'deposit', amount: '1' })]);
  const first = await collect(chat({ address: wallet, message: 'deposit 1' }));
  const other = StrKey.encodeContract(Buffer.alloc(32, 2));
  const stolen = await collect(chat({ address: other, threadId: first.id, result: { status: 'done' } }));
  assert.match(stolen.text, /expired/);
  assert.equal(seen.length, 1);
});

test('private send carries no amount or recipient, and hides error text', async () => {
  const { chat, seen } = scripted([
    call({ action: 'private_send', amount: '9', to: friend }),
    new AIMessage('That did not work.'),
  ]);
  const first = await collect(chat({ address: wallet, message: 'send privately' }));
  assert.deepEqual(first.action, { action: 'private_send' });
  await collect(chat({ address: wallet, threadId: first.id, result: { status: 'failed', error: 'not enough for 9' } }));
  assert.doesNotMatch(String(seen[1]!.at(-1)!.content), /not enough/);
});

test('no action is offered without a passkey wallet or with a bad recipient', async () => {
  for (const [address, args] of [
    [undefined, { action: 'deposit', amount: '1' }],
    [friend, { action: 'deposit', amount: '1' }],
    [wallet, { action: 'send', amount: '1', asset: 'USDC', to: 'GABC' }],
    [wallet, { action: 'withdraw', amount: '-1' }],
  ] as const) {
    const { chat } = scripted([call(args), new AIMessage('No.')]);
    const out = await collect(chat({ address, message: 'go' } as ChatInput));
    assert.equal(out.action, undefined);
    assert.equal(out.text, 'No.');
  }
});

test('refuses sending to your own wallet', () => {
  assert.throws(() => toAction({ action: 'send', amount: '1', asset: 'XLM', to: wallet }, wallet), /own wallet/);
});

test('continues a saved chat the server no longer holds', async () => {
  const { chat, seen } = scripted([new AIMessage('Yes.')]);
  await collect(chat({ address: wallet, threadId: 'gone', message: 'and now?', history: [{ me: true, text: 'hi' }, { me: false, text: 'hello' }] }));
  assert.deepEqual(seen[0]!.slice(1).map((m) => [m.role, m.content]), [['user', 'hi'], ['assistant', 'hello'], ['user', 'and now?']]);
});
