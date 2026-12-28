import { z } from 'zod';
import { env } from './config.ts';
import { callModel, type Message } from './llm.ts';
import { json, runTool, tools } from './tools.ts';

const SYSTEM = `You are Xavier, the assistant for a delta-neutral funding vault on Stellar testnet.
Answer in plain English, briefly, using tool results for every figure. Never promise returns or give investment advice.
A positive funding rate means the vault's short receives it, a negative one means it pays; if an older record says otherwise, it is wrong.
Unit prices are per one coin, not the size of a position: give a position's size with its value in dollars.
You can prepare deposits and withdrawals, but only the user can sign them.`;

async function offline(question: string) {
  const q = question.toLowerCase();
  if (/why|decision|veto|sentinel|did/.test(q)) {
    const recent = (await runTool('get_decisions', {})) as { text: string | null; kind: string; symbol: string }[];
    if (!recent.length) return 'No decisions have been made yet.';
    return recent.slice(0, 3).map((d) => d.text ?? `${d.kind} ${d.symbol}`).join('\n\n');
  }
  const v = (await runTool('get_vault', {})) as any;
  const markets = v.markets
    .map((m: any) => `${m.market}: ${m.spotUnits} held and ${m.shortUnits} short, funding ${m.fundingPercentPerYear}% a year`)
    .join('\n');
  return `The vault is worth $${v.totalValueUsd.toFixed(2)} and 1 xvUSD is $${v.xvUsdPrice.toFixed(4)}.\n${markets}`;
}

export async function ask(question: string, address?: string): Promise<string> {
  if (!env.llmKey) return offline(question);
  const specs = Object.entries(tools).map(([name, t]) => ({
    type: 'function',
    function: { name, description: t.description, parameters: z.toJSONSchema(z.object(t.schema)) },
  }));
  const messages: Message[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: address ? `My address is ${address}.\n\n${question}` : question },
  ];
  for (let turn = 0; turn < 4; turn++) {
    const reply = await callModel(messages, specs, 800);
    if (!reply.tool_calls?.length) return reply.content?.trim() || 'I have no answer for that.';
    messages.push(reply);
    for (const call of reply.tool_calls) {
      let content: string;
      try {
        content = json(await runTool(call.function.name, JSON.parse(call.function.arguments || '{}')));
      } catch (error) {
        content = `Error: ${(error as Error).message}`;
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content });
    }
  }
  return 'I could not finish that. Try a narrower question.';
}
