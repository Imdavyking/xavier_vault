// Publishes funding rates, and calls the safety net when a short thins.
import { i128, invoke, sym } from "./chain.ts";
import { deployments, env } from "./config.ts";
import { loadRole } from "./roles.ts";
import { ensureFunded } from "./fund.ts";
import { loop } from "./loop.ts";
import { fundingRates } from "./funding.ts";
import * as noether from "./noether.ts";
import { getRules, getState } from "./vault.ts";

const publisher = loadRole("publisher");
const { key } = publisher;

loop("keeper", env.loopSeconds * 2, async () => {
  if ((await ensureFunded(key)) === "funded")
    console.log(`[keeper] funded publisher ${key.publicKey()} from friendbot`);
  const d = deployments();
  // Without rates nothing new opens, but the safety net must carry on.
  const rates = await fundingRates().catch((error: Error) => {
    console.warn(`[keeper] no funding rates: ${error.message}`);
    return new Map<string, bigint>();
  });
  for (const { symbol } of d.assets) {
    const rate = rates.get(symbol);
    if (rate === undefined) continue;
    try {
      await invoke(publisher.signer, d.vault, "set_funding", [sym(symbol), i128(rate)]);
    } catch (error) {
      console.warn(`[keeper] could not update ${symbol}: ${(error as Error).message}`);
    }
  }
  const [state, rules] = await Promise.all([getState(), getRules()]);
  for (const m of state.markets) {
    if (m.perp_size === 0n) continue;
    const notional = (m.perp_size * m.price) / 100_000_000_000_000n;
    if (m.perp_equity * 10_000n < notional * BigInt(rules.min_margin_bps)) {
      try {
        const { hash } = await invoke(key, d.vault, "protect", [sym(m.symbol)]);
        console.log(`[keeper] protected ${m.symbol} in ${hash}`);
      } catch (error) {
        // Out of money to top up (#114), or already liquidated (#104): close the pair instead.
        if (!/#(104|114)\b/.test((error as Error).message)) throw error;
        console.warn(`[keeper] could not top up ${m.symbol}: ${(error as Error).message}`);
        console.log(`[keeper] closed ${m.symbol} in ${(await noether.close(m.symbol)).hash}`);
      }
    }
  }
});
