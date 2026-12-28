// Tools shared by Ask Xavier and the MCP server. They read and prepare; none can sign.
import { StrKey } from '@stellar/stellar-sdk';
import { z } from 'zod';
import { prepareUnsigned, read } from './chain.ts';
import { deployments, env } from './config.ts';
import {
  decisions, depositArgs, getRules, getState, num, parseAmount, price, shareBalance, usdBalance, withdrawArgs, xlmBalance,
} from './vault.ts';

const address = z.string().refine((a) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a), 'not a Stellar address');

async function vaultSummary() {
  const s = await getState();
  return {
    totalValueUsd: num(s.nav), idleUsd: num(s.idle), xvUsdSupply: num(s.supply),
    xvUsdPrice: num(s.share_price), depositPrice: num(s.deposit_price ?? s.share_price), paused: s.paused,
    markets: s.markets.map((m) => ({
      market: m.symbol, spotUnits: num(m.units), shortUnits: num(m.perp_size), priceUsd: price(m.price),
      spotValueUsd: num(m.spot_value), perpEquityUsd: num(m.perp_equity), perpPnlUsd: num(m.perp_pnl),
      fundingPercentPerYear: Number(m.rate_bps) / 100, targetUnits: num(m.target), targetValueUsd: Number((num(m.target) * price(m.price)).toFixed(2)),
    })),
  };
}

async function prepare(kind: 'deposit' | 'withdraw', from: string, amountText: string) {
  const amount = parseAmount(amountText);
  if (StrKey.isValidContract(from)) {
    return {
      action: kind,
      signWith: 'passkey',
      open: `${env.webUrl}/app?action=${kind}&amount=${encodeURIComponent(amountText)}`,
      note: 'Open this link and approve with your passkey. Nothing has been submitted.',
    };
  }
  const s = await getState();
  // Accept at most 1% less than the current quote.
  const args = kind === 'deposit'
    ? depositArgs(from, amount, (((amount * 10_000_000n) / (s.deposit_price ?? s.share_price)) * 99n) / 100n)
    : withdrawArgs(from, amount, (((amount * s.share_price) / 10_000_000n) * 99n) / 100n);
  return {
    action: kind,
    signWith: 'your wallet',
    unsignedXdr: await prepareUnsigned(from, deployments().vault, kind, args),
    networkPassphrase: env.passphrase,
    note: 'Unsigned. Review it and sign it in your own wallet. Nothing has been submitted.',
  };
}

export const tools = {
  get_vault: {
    description: 'Current vault value, xvUSD price and every hedged market.',
    schema: {},
    run: () => vaultSummary(),
  },
  get_rules: {
    description: 'The fixed on-chain sizing and risk rules.',
    schema: {},
    run: async () => Object.fromEntries(Object.entries(await getRules()).map(([k, v]) => [k, Number(v)])),
  },
  get_decisions: {
    description: 'Recent agent decisions with explanations and seal verification.',
    schema: {},
    run: () => decisions(12),
  },
  get_balances: {
    description: 'USDC, XLM and public xvUSD balances of an address.',
    schema: { address },
    run: async ({ address }: { address: string }) => ({
      usdc: num(await usdBalance(address)), xlm: num(await xlmBalance(address)), xvUsd: num(await shareBalance(address)),
    }),
  },
  prepare_deposit: {
    description: 'Prepare (never sign or send) a USDC deposit for xvUSD.',
    schema: { address, amount: z.string() },
    run: ({ address, amount }: { address: string; amount: string }) => prepare('deposit', address, amount),
  },
  prepare_withdraw: {
    description: 'Prepare (never sign or send) a withdrawal of an xvUSD amount.',
    schema: { address, amount: z.string() },
    run: ({ address, amount }: { address: string; amount: string }) => prepare('withdraw', address, amount),
  },
};

export type ToolName = keyof typeof tools;

export async function runTool(name: string, input: unknown) {
  const tool = Object.hasOwn(tools, name) ? tools[name as ToolName] : undefined;
  if (!tool) throw new Error(`unknown tool ${name}`);
  return (tool.run as (i: any) => Promise<unknown>)(z.object(tool.schema).parse(input));
}

export const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2);
