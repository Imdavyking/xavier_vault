// Publishes prices, checkpoints funding and calls the safety net when a short thins.
import { i128, invoke, otherAsset, read, sym } from "./chain.ts";
import { deployments, env } from "./config.ts";
import { loadRole } from "./roles.ts";
import { ensureFunded } from "./fund.ts";
import { loop } from "./loop.ts";
import { keeperPrice, toFeed } from "./prices.ts";
import { getRules, getState } from "./vault.ts";

const publisher = loadRole("publisher");
const { key } = publisher;

loop("keeper", env.loopSeconds * 2, async () => {
  if ((await ensureFunded(key)) === "funded")
    console.log(`[keeper] funded publisher ${key.publicKey()} from friendbot`);
  const d = deployments();
  // An older deployment may read gold from an upstream oracle: that one is not ours to publish.
  const upstreamGold = (d as { goldSource?: string | null }).goldSource;
  // Price what the deployed vault holds, which may differ from what this code would deploy.
  for (const m of (await getState()).markets) {
    if (m.symbol === "XAU" && upstreamGold) {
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
    await invoke(publisher.signer, d.priceFeed, "set_price", [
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
