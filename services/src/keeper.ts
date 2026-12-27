// Publishes prices and funding rates, and calls the safety net when a short thins.
import { i128, invoke, otherAsset, read, sym } from "./chain.ts";
import { deployments, env } from "./config.ts";
import { loadRole } from "./roles.ts";
import { ensureFunded } from "./fund.ts";
import { loop } from "./loop.ts";
import { fundingRates } from "./funding.ts";
import * as noether from "./noether.ts";
import { keeperPrice, toFeed } from "./prices.ts";
import { getRules, getState } from "./vault.ts";

const publisher = loadRole("publisher");
const { key } = publisher;

loop("keeper", env.loopSeconds * 2, async () => {
  if ((await ensureFunded(key)) === "funded")
    console.log(`[keeper] funded publisher ${key.publicKey()} from friendbot`);
  const d = deployments();
  // Without rates nothing new opens, but prices and the safety net must carry on.
  const rates = await fundingRates().catch((error: Error) => {
    console.warn(`[keeper] no funding rates: ${error.message}`);
    return new Map<string, bigint>();
  });
  // Price what the deployed vault holds, which may differ from what this code would deploy.
  for (const m of (await getState()).markets) {
    const last = await read<{ price: bigint } | undefined>(
      d.priceFeed,
      "lastprice",
      [otherAsset(m.symbol)],
    );
    const next = await keeperPrice(
      m.symbol,
      last ? Number(last.price) / 1e14 : null,
    );
    await invoke(publisher.signer, d.priceFeed, "set_price", [
      otherAsset(m.symbol),
      i128(toFeed(next)),
    ]);
    const rate = rates.get(m.symbol);
    if (rate !== undefined) await invoke(publisher.signer, d.vault, "set_funding", [sym(m.symbol), i128(rate)]);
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
