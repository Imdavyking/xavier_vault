import { Asset } from "@stellar/stellar-sdk";
import { addr, i128, read, readRaw, sym, u64 } from "./chain.ts";
import { deployments, env } from "./config.ts";
import { getNote } from "./notes.ts";
import { createHash } from "node:crypto";

export const UNIT = 10_000_000n;
export const num = (v: bigint | number, decimals = 7) =>
  Number(v) / 10 ** decimals;
export const price = (v: bigint) => num(v, 14);

/** Parses a decimal amount without floating point. */
export function parseAmount(text: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!match)
    throw new Error(
      "Amount must be a positive number with at most 7 decimals.",
    );
  const value =
    BigInt(match[1]) * UNIT + BigInt((match[2] ?? "").padEnd(7, "0"));
  if (value <= 0n) throw new Error("Amount must be greater than zero.");
  return value;
}

export interface MarketState {
  symbol: string;
  weight_bps: number;
  units: bigint;
  price: bigint;
  spot_value: bigint;
  perp_size: bigint;
  perp_equity: bigint;
  perp_pnl: bigint;
  rate_bps: bigint;
  target: bigint;
}
export interface VaultState {
  nav: bigint;
  idle: bigint;
  supply: bigint;
  share_price: bigint;
  paused: boolean;
  markets: MarketState[];
}
export interface Rules {
  buffer_bps: number;
  margin_bps: number;
  min_margin_bps: number;
  enter_rate_bps: bigint;
  exit_rate_bps: bigint;
  drift_bps: number;
  slippage_bps: number;
  price_band_bps: number;
  proposal_ttl: bigint;
  max_price_age: bigint;
  min_deposit: bigint;
}
export interface Proposal {
  id: bigint;
  symbol: string;
  current: bigint;
  target: bigint;
  price: bigint;
  rate_bps: bigint;
  expires: bigint;
  adds_risk: boolean;
  status: number;
}
export const Status = {
  Pending: 0,
  Approved: 1,
  Vetoed: 2,
  Executed: 3,
} as const;

export const getState = () => read<VaultState>(deployments().vault, "state");
export const getRules = () => read<Rules>(deployments().vault, "get_rules");
export const proposalCount = () =>
  read<bigint>(deployments().vault, "proposal_count");
export const getProposal = (id: bigint) =>
  read<Proposal>(deployments().vault, "get_proposal", [u64(id)]);
export const shareBalance = (who: string) =>
  read<bigint>(deployments().vault, "balance", [addr(who)]);
export const usdBalance = (who: string) =>
  read<bigint>(deployments().usd.contract, "balance", [addr(who)]);
/** Native XLM through its Stellar Asset Contract, so it reads the same way as USDC. */
export const xlmBalance = (who: string) =>
  read<bigint>(Asset.native().contractId(env.passphrase), "balance", [
    addr(who),
  ]);

/** The newest proposals, oldest first. */
export async function recentProposals(limit = 8): Promise<Proposal[]> {
  const count = await proposalCount();
  const ids: bigint[] = [];
  for (let id = count; id > 0n && ids.length < limit; id--) ids.unshift(id);
  return Promise.all(ids.map(getProposal));
}

/**
 * Reads the newest decision records and checks the seal: each record's hash
 * must equal the next record's `prev`, the last must equal the on-chain head,
 * and each explanation must hash to the sealed value.
 */
export async function decisions(limit = 20) {
  const { vault } = deployments();
  const count = await read<bigint>(vault, "record_count");
  const head = Buffer.from(await read<Uint8Array>(vault, "head")).toString(
    "hex",
  );
  const seqs: bigint[] = [];
  for (let s = count; s > 0n && seqs.length < limit; s--) seqs.unshift(s);
  const raws = await Promise.all(
    seqs.map((s) => readRaw(vault, "get_record", [u64(s)])),
  );
  const { scValToNative } = await import("@stellar/stellar-sdk");
  const records = raws.map((raw) => ({
    hash: createHash("sha256").update(raw.toXdr()).digest("hex"),
    data: scValToNative(raw),
  }));
  const texts = await Promise.all(records.map((r) => getNote(Buffer.from(r.data.note).toString("hex"))));
  return records
    .map((r, i) => {
      const note = Buffer.from(r.data.note).toString("hex");
      const next = records[i + 1];
      const expected = next
        ? Buffer.from(next.data.prev).toString("hex")
        : head;
      const text = texts[i]!;
      return {
        seq: Number(r.data.seq),
        kind: String(r.data.kind),
        symbol: String(r.data.symbol),
        proposal: Number(r.data.proposal),
        at: Number(r.data.at),
        note,
        text,
        sealed: r.hash === expected,
        textMatches:
          text !== null &&
          createHash("sha256").update(text).digest("hex") === note,
      };
    })
    .reverse();
}

export const depositArgs = (
  from: string,
  amount: bigint,
  minShares: bigint,
) => [addr(from), i128(amount), i128(minShares)];
export const withdrawArgs = (
  from: string,
  shares: bigint,
  minAmount: bigint,
) => [addr(from), i128(shares), i128(minAmount)];
export const marketInfo = (symbol: string) =>
  read<{
    long_size: bigint;
    short_size: bigint;
    base_bps: bigint;
    slope_bps: bigint;
    cap_bps: bigint;
  }>(deployments().perp, "market_info", [sym(symbol)]);
