// The chat agent, built on LangGraph. It reads the vault and proposes wallet
// actions, but cannot sign or send: a proposal pauses the graph until the user
// confirms it in the browser, where their passkey signs.
import { randomUUID } from 'node:crypto';
import { StrKey } from '@stellar/stellar-sdk';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import type { RunnableConfig } from '@langchain/core/runnables';
import { Command, END, interrupt, MemorySaver, MessagesAnnotation, START, StateGraph } from '@langchain/langgraph';
import { ChatOpenAI } from '@langchain/openai';
import { z } from 'zod';
import { ask } from './ask.ts';
import { env } from './config.ts';
import { json, runTool, tools } from './tools.ts';

const SYSTEM = `You are Xavier, the assistant for a delta-neutral funding vault on Stellar testnet.
Answer in plain English, briefly, using tool results for every figure. Never promise returns or give investment advice.
A positive funding rate means the vault's short receives it, a negative one means it pays; if an older record says otherwise, it is wrong.
Unit prices are per one coin, not the size of a position: give a position's size with its value in dollars.

When the user wants to move money, call propose_action. It shows them a confirmation card; nothing happens until they confirm and sign with their passkey.
- deposit: USDC into the vault for xvUSD. withdraw: xvUSD back to USDC.
- send: a public transfer of XLM, USDC or xvUSD to another address.
- enable_private, move_to_private, private_send, move_to_public: private xvUSD, which hides private balances and the amounts of private sends. Both sender and recipient must enable it once, and funds must be moved to private before a private send. Amounts moved in or out are public.
- For private_send, never ask for the recipient or amount: the user types them into the card, so you do not see them.
Never invent an amount or address; ask for whatever is missing. Propose one action at a time.
Only say an action happened if its result says "done".`;

const ACTIONS = ['deposit', 'withdraw', 'send', 'enable_private', 'move_to_private', 'private_send', 'move_to_public'] as const;
const WITH_AMOUNT: string[] = ['deposit', 'withdraw', 'send', 'move_to_private', 'move_to_public'];
const isPrivate = (action: string) => action.includes('private') || action === 'move_to_public';

const proposal = z.object({
  action: z.enum(ACTIONS),
  amount: z.string().optional().describe('Decimal amount, such as "25.5". Not used by enable_private or private_send.'),
  asset: z.enum(['XLM', 'USDC', 'xvUSD']).optional().describe('Only for send.'),
  to: z.string().optional().describe('Recipient address. Only for send.'),
});

export type Action = { action: (typeof ACTIONS)[number]; amount?: string; asset?: 'XLM' | 'USDC' | 'xvUSD'; to?: string };

export const outcome = z.object({
  status: z.enum(['done', 'cancelled', 'failed']),
  error: z.string().max(200).optional(),
});
export type Outcome = z.infer<typeof outcome>;

/** Checks a proposal and keeps only the fields its action uses. */
export function toAction(input: unknown, from: string): Action {
  const p = proposal.parse(input);
  const action: Action = { action: p.action };
  if (WITH_AMOUNT.includes(p.action)) {
    if (!p.amount || !/^\d{1,12}(\.\d{1,7})?$/.test(p.amount) || !(Number(p.amount) > 0)) {
      throw new Error('A positive amount with at most 7 decimals is required. Ask the user.');
    }
    action.amount = p.amount;
  }
  if (p.action === 'send') {
    if (!p.asset) throw new Error('Which asset: XLM, USDC or xvUSD? Ask the user.');
    if (!p.to || !(StrKey.isValidContract(p.to) || StrKey.isValidEd25519PublicKey(p.to))) {
      throw new Error('A valid G or C recipient address is required. Ask the user.');
    }
    if (p.to === from) throw new Error('The recipient is the user\'s own wallet. Ask for another address.');
    Object.assign(action, { asset: p.asset, to: p.to });
  }
  return action;
}

const specs = [
  ...Object.entries(tools)
    .filter(([name]) => !name.startsWith('prepare_'))
    .map(([name, t]) => ({
      type: 'function' as const,
      function: { name, description: t.description, parameters: z.toJSONSchema(z.object(t.schema)) },
    })),
  {
    type: 'function' as const,
    function: {
      name: 'propose_action',
      description: 'Show the user a confirmation card for a wallet action and wait for the result.',
      parameters: z.toJSONSchema(proposal),
    },
  },
];

function graphFor(model: BaseChatModel) {
  const bound = model.bindTools!(specs);

  async function agent(state: typeof MessagesAnnotation.State, config: RunnableConfig) {
    const address = config.configurable?.address as string | undefined;
    const who = address ? `The user's wallet is ${address}.` : 'The user is not signed in, so no action can be proposed. Ask them to sign in first.';
    return { messages: [await bound.invoke([new SystemMessage(`${SYSTEM}\n\n${who}`), ...state.messages], config)] };
  }

  async function act(state: typeof MessagesAnnotation.State, config: RunnableConfig) {
    const address = config.configurable?.address as string | undefined;
    const calls = (state.messages.at(-1) as AIMessage).tool_calls ?? [];
    const results: ToolMessage[] = [];
    // This node runs again from the top after a confirmation, so it asks before doing anything else.
    const first = calls.find((c) => c.name === 'propose_action');
    for (const call of [...(first ? [first] : []), ...calls.filter((c) => c !== first)]) {
      let content: string;
      let action: Action | undefined;
      try {
        if (call === first) {
          // Only passkey wallets can sign from the card.
          if (!address || !StrKey.isValidContract(address)) throw new Error('The user must sign in with a passkey wallet first.');
          action = toAction(call.args, address);
        } else if (call.name === 'propose_action') {
          throw new Error('Only one action at a time. Propose this one after the first is finished.');
        } else if (call.name.startsWith('prepare_')) {
          throw new Error('unknown tool');
        }
        content = action ? '' : json(await runTool(call.name, call.args));
      } catch (error) {
        content = `Error: ${(error as Error).message}`;
      }
      // Outside the try: interrupt pauses the graph by throwing.
      if (action) {
        const result = interrupt<Action, Outcome>(action);
        // Wallet errors on private actions can contain the amount or recipient.
        content = json(isPrivate(action.action) ? { status: result.status } : result);
      }
      results.push(new ToolMessage({ tool_call_id: call.id!, content }));
    }
    return { messages: results };
  }

  return new StateGraph(MessagesAnnotation)
    .addNode('agent', agent)
    .addNode('act', act)
    .addEdge(START, 'agent')
    .addConditionalEdges('agent', (s) => ((s.messages.at(-1) as AIMessage).tool_calls?.length ? 'act' : END), ['act', END])
    .addEdge('act', 'agent')
    .compile({ checkpointer: new MemorySaver() });
}

export type ChatEvent =
  | { type: 'thread'; id: string }
  | { type: 'token'; text: string }
  | { type: 'action'; action: Action }
  | { type: 'error'; message: string };

export type ChatInput = { threadId?: string; address?: string } & (
  | { message: string; history?: { me: boolean; text: string }[] }
  | { result: Outcome }
);

const MAX_THREADS = 200;
const MAX_MESSAGES = 40;

export function createAssistant(model: BaseChatModel) {
  const graph = graphFor(model);
  const saver = graph.checkpointer as MemorySaver;
  // Conversations live in memory, oldest dropped first. A restart clears them.
  const threads = new Map<string, { address?: string; running: boolean }>();

  async function forget(id: string) {
    threads.delete(id);
    await saver.deleteThread(id);
  }

  return async function* chat(input: ChatInput, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
    let id = input.threadId;
    let thread = id ? threads.get(id) : undefined;
    if (thread?.running) throw new Error('Still answering. Wait a moment.');
    // A conversation belongs to the wallet that started it.
    if (thread && thread.address !== input.address) thread = undefined;

    const state = thread ? await graph.getState({ configurable: { thread_id: id } }) : undefined;
    const waiting = !!state?.tasks.some((t) => t.interrupts.length);
    if ('result' in input) {
      if (!waiting) {
        yield { type: 'token', text: 'That chat has expired. Check your balances to confirm what happened.' };
        return;
      }
    } else if (waiting || (state?.values.messages?.length ?? 0) >= MAX_MESSAGES) {
      thread = undefined;
    }

    // A new server thread for a saved chat starts from the turns the browser kept.
    const earlier = !thread && 'history' in input ? input.history ?? [] : [];
    if (!thread) {
      id = randomUUID();
      thread = { address: input.address, running: false };
    }
    thread.running = true;
    threads.delete(id!);
    threads.set(id!, thread);
    for (const [old, t] of threads) {
      if (threads.size <= MAX_THREADS) break;
      if (!t.running) await forget(old);
    }

    let finished = false;
    try {
      yield { type: 'thread', id: id! };
      const config = { configurable: { thread_id: id, address: input.address } };
      const stream = await graph.stream(
        'result' in input ? new Command({ resume: input.result }) : { messages: [...earlier.map((t) => ({ role: t.me ? 'user' : 'assistant', content: t.text })), { role: 'user', content: input.message }] },
        { ...config, streamMode: 'messages', recursionLimit: 12, signal },
      );
      let current: string | undefined;
      for await (const [chunk, meta] of stream) {
        if (meta.langgraph_node !== 'agent' || !chunk.text) continue;
        // Keep separate replies apart, such as text before and after a tool call.
        const gap = current && current !== chunk.id ? '\n\n' : '';
        current = chunk.id;
        yield { type: 'token', text: gap + chunk.text };
      }
      const after = await graph.getState(config);
      const action = after.tasks.flatMap((t) => t.interrupts)[0]?.value as Action | undefined;
      if (action) yield { type: 'action', action };
      finished = true;
    } finally {
      thread.running = false;
      // A broken run can leave a tool call without a result, which no model accepts.
      if (!finished) await forget(id!);
    }
  };
}

let assistant: ReturnType<typeof createAssistant> | undefined;

export async function* chat(input: ChatInput, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
  // Without a model key there is no agent, only the fixed answers.
  if (!env.llmKey) {
    yield { type: 'token', text: 'message' in input ? await ask(input.message, input.address) : 'Done.' };
    return;
  }
  assistant ??= createAssistant(new ChatOpenAI({
    model: env.llmModel,
    apiKey: env.llmKey,
    maxTokens: 800,
    streaming: true,
    timeout: 30_000,
    maxRetries: 1,
    configuration: { baseURL: 'https://openrouter.ai/api/v1' },
  }));
  yield* assistant(input, signal);
}
