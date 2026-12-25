// Model access through OpenRouter's chat completions API.
import { env } from './config.ts';

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export async function callModel(messages: Message[], tools?: unknown[], maxTokens = 600): Promise<Message> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.llmKey}` },
    body: JSON.stringify({ model: env.llmModel, max_tokens: maxTokens, messages, tools }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`model request failed with status ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const message = ((await res.json()) as { choices?: { message: Message }[] }).choices?.[0]?.message;
  if (!message) throw new Error('model returned no answer');
  return message;
}

/** One question, one answer, no tools. */
export async function complete(system: string, user: string): Promise<string> {
  const reply = await callModel([{ role: 'system', content: system }, { role: 'user', content: user }]);
  return reply.content?.trim() ?? '';
}

/** Rewrites facts in plain English. Falls back to the facts if no model is available. */
export async function explain(facts: string): Promise<string> {
  if (!env.llmKey) return facts;
  try {
    const out = await complete(
      'You explain one vault decision to a non-expert in at most three short sentences. Use only the facts given. Never add numbers, predictions or advice.',
      facts,
    );
    return out || facts;
  } catch (error) {
    console.warn('[model] using the plain facts:', (error as Error).message);
    return facts;
  }
}
