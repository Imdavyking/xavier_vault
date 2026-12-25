// Publishes prices, checkpoints funding and calls the safety net when a short thins.
import { Keypair } from "@stellar/stellar-sdk";
import { i128, invoke, otherAsset, read, sym } from "./chain.ts";
import { deployments, env, secret } from "./config.ts";
import { ensureFunded } from "./fund.ts";
import { loop } from "./loop.ts";
import { MARKETS, keeperPrice, toFeed } from "./prices.ts";
import { getRules, getState } from "./vault.ts";

const key = Keypair.fromSecret(secret("PUBLISHER_SECRET"));

loop("keeper", env.loopSeconds * 2, async () => {
  if ((await ensureFunded(key)) === "funded")
    console.log(`[keeper] funded publisher ${key.publicKey()} from friendbot`);
  const d = deployments();
  for (const m of MARKETS) {
    // Upstream-priced assets need no publishing, only a funding checkpoint.
    if (m.symbol === "XAU" && d.goldSource) {
      await invoke(key, d.perp, "accrue", [sym(m.symbol)]);
      continue;
    }
    const last = await read<{ price: bigint } | undefined>(
      d.priceFeed,
      "lastprice",
      [otherAsset(m.symbol)],
    );
    const next = await keeperPrice(
      m.symbol,
      last ? Number(last.price) / 1e14 : null,
    );
    await invoke(key, d.priceFeed, "set_price", [
      otherAsset(m.symbol),
      i128(toFeed(next)),
    ]);
    await invoke(key, d.perp, "accrue", [sym(m.symbol)]);
  }
  const [state, rules] = await Promise.all([getState(), getRules()]);
  for (const m of state.markets) {
    if (m.perp_size === 0n) continue;
    const notional = (m.perp_size * m.price) / 100_000_000_000_000n;
    if (m.perp_equity * 10_000n < notional * BigInt(rules.min_margin_bps)) {
      const { hash } = await invoke(key, d.vault, "protect", [sym(m.symbol)]);
      console.log(`[keeper] protected ${m.symbol} in ${hash}`);
    }
  }
});
