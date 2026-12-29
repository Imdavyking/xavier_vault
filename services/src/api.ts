import { createReadStream, existsSync, statSync } from "node:fs";
import { latestFunding } from "./funding.ts";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { extname, join, normalize } from "node:path";
import { Asset, Keypair, StrKey } from "@stellar/stellar-sdk";
import { ask } from "./ask.ts";
import { chat, outcome, type ChatInput } from "./assistant.ts";
import { complete, feeFor } from "./cctp.ts";
import { CCTP, deployments, env, root, secret } from "./config.ts";
import { sponsor } from "./sponsor.ts";
import { exitPrices } from "./noether.ts";
import { readChecks } from "./debug.ts";
import { json, runTool } from "./tools.ts";
import { localFacilitator, paywall } from "./x402.ts";
import {
  decisions,
  getState,
  shareBalance,
  usdBalance,
  xlmBalance,
  num,
} from "./vault.ts";

const sponsorKey = Keypair.fromSecret(secret("SPONSOR_SECRET"));
const dist = join(root, "web/dist");
let paid: ReturnType<typeof paywall> | undefined;
const getPaywall = () =>
  (paid ??= paywall({
    facilitator: localFacilitator(secret("FACILITATOR_SECRET"), env.rpcUrl),
    asset: deployments().usd.contract,
    payTo: deployments().vault,
    publicUrl: env.webUrl,
  }));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

const hits = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number) {
  // A ceiling per route too, because a forwarded address can be forged.
  const route = key.slice(0, key.indexOf(":"));
  if (route !== "all") limit(`all:${route}`, max * 10, windowMs);
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max)
    throw Object.assign(new Error("Too many requests. Wait a few minutes."), {
      status: 429,
    });
  hits.set(key, [...recent, now]);
}

async function body(req: IncomingMessage): Promise<any> {
  if (!req.headers["content-type"]?.startsWith("application/json"))
    throw new Error("send JSON");
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 100_000) throw new Error("request too large");
  }
  return JSON.parse(text || "{}");
}

function reply(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(json(data));
}

const requireAddress = (a: unknown): string => {
  if (
    typeof a !== "string" ||
    !(StrKey.isValidContract(a) || StrKey.isValidEd25519PublicKey(a))
  ) {
    throw new Error("a valid Stellar address is required");
  }
  return a;
};

function chatInput(input: any): ChatInput {
  const base = {
    threadId: typeof input.threadId === "string" ? input.threadId : undefined,
    address: input.address ? requireAddress(input.address) : undefined,
  };
  if (input.result !== undefined)
    return { ...base, result: outcome.parse(input.result) };
  const { message } = input;
  if (typeof message !== "string" || !message.trim() || message.length > 1000)
    throw new Error("ask a question");
  const history = (Array.isArray(input.history) ? input.history.slice(-20) : [])
    .filter((t: any) => typeof t?.text === "string" && t.text)
    .map((t: any) => ({ me: t.me === true, text: t.text.slice(0, 2000) }));
  return { ...base, message, history };
}

/** Sends the agent's reply as server-sent events, as it is written. */
async function streamChat(res: ServerResponse, input: ChatInput) {
  const stop = new AbortController();
  res.on("close", () => stop.abort());
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    "x-accel-buffering": "no",
  });
  const send = (event: unknown) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  try {
    for await (const event of chat(input, stop.signal)) send(event);
  } catch (error) {
    // The headers are gone, so the failure travels as an event.
    console.warn("[chat]", (error as Error).message);
    send({ type: "error", message: "I could not finish that. Try again." });
  }
  res.end();
}

let funding: { at: number; rates: ReturnType<typeof latestFunding> } | undefined;

/** The vault, plus each market's latest rate as read from Noether's events. */
async function vaultWithFunding() {
  if (!funding || Date.now() - funding.at > 60_000) {
    // Without it the page still shows the rate the vault holds.
    funding = { at: Date.now(), rates: latestFunding().catch(() => new Map()) };
  }
  const [view, rates] = await Promise.all([runTool("get_vault", {}) as Promise<any>, funding.rates]);
  return {
    ...view,
    markets: view.markets.map((m: { market: string }) => {
      const f = rates.get(m.market);
      return f ? { ...m, noether: { percentPerYear: Number(f.bps) / 100, at: f.at } } : m;
    }),
  };
}

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  // Behind Render's proxy the socket address is shared by every visitor.
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  const ip = forwarded || (req.socket.remoteAddress ?? "");
  const route = `${req.method} ${url.pathname}`;
  if (route === "GET /api/config") {
    return reply(res, 200, {
      ...deployments(),
      rpcUrl: env.rpcUrl,
      passphrase: env.passphrase,
    });
  }
  if (route === "GET /api/vault")
    return reply(res, 200, await vaultWithFunding());
  if (route === "GET /api/exit-prices") {
    limit(`exit:${ip}`, 60, 600_000);
    const { markets } = await getState();
    return reply(res, 200, await exitPrices(markets.filter((m) => m.units > 0n).map((m) => m.symbol)));
  }
  if (route === "GET /api/rules")
    return reply(res, 200, await runTool("get_rules", {}));
  if (route === "GET /api/decisions") return reply(res, 200, await decisions());
  if (route === "GET /api/debug/sentinel") return reply(res, 200, readChecks());
  if (route === "GET /api/balances") {
    const who = requireAddress(url.searchParams.get("address"));
    return reply(res, 200, {
      usdc: num(await usdBalance(who)),
      xlm: num(await xlmBalance(who)),
      xvUsd: num(await shareBalance(who)),
    });
  }
  if (route === "GET /api/cctp/fee" || route === "POST /api/cctp/complete") {
    limit(`cctp:${ip}`, 300, 600_000);
    const input =
      req.method === "GET"
        ? { domain: url.searchParams.get("domain") }
        : await body(req);
    const domain = Number(input.domain);
    if (input.domain === null || !CCTP.sourceDomains.includes(domain))
      throw new Error("unsupported source chain");
    if (req.method === "GET") return reply(res, 200, await feeFor(domain));
    // Solana (domain 5) signatures are base58; EVM hashes are hex.
    const pattern =
      domain === 5 ? /^[1-9A-HJ-NP-Za-km-z]{64,88}$/ : /^0x[0-9a-fA-F]{64}$/;
    if (typeof input.txHash !== "string" || !pattern.test(input.txHash))
      throw new Error("a transaction hash is required");
    return reply(res, 200, await complete(sponsorKey, domain, input.txHash));
  }
  if (route === "POST /api/chat") {
    limit(`chat:${ip}`, 40, 600_000);
    return streamChat(res, chatInput(await body(req)));
  }
  if (route === "POST /api/ask") {
    limit(`ask:${ip}`, 20, 600_000);
    const { question, address } = await body(req);
    if (
      typeof question !== "string" ||
      !question.trim() ||
      question.length > 1000
    )
      throw new Error("ask a question");
    return reply(res, 200, {
      answer: await ask(
        question,
        address ? requireAddress(address) : undefined,
      ),
    });
  }
  if (route === "GET /api/x402/report" || route === "GET /api/x402/ask") {
    limit(`x402:${ip}`, 60, 600_000);
    const question = url.searchParams.get("q")?.trim() ?? "";
    const asking = url.pathname === "/api/x402/ask";
    if (asking && (!question || question.length > 1000))
      throw new Error("pass a question in ?q=");
    // Fees go to holders, so there must be some.
    if ((await getState()).supply === 0n) {
      return reply(res, 503, {
        error: "Paid access opens after the first deposit.",
      });
    }
    return getPaywall()(
      req,
      res,
      url.pathname as "/api/x402/report" | "/api/x402/ask",
      async () =>
        asking
          ? { answer: await ask(question) }
          : {
              vault: await runTool("get_vault", {}),
              rules: await runTool("get_rules", {}),
              decisions: await decisions(),
            },
    );
  }
  if (route === "POST /api/sponsor") {
    limit(`sponsor:${ip}`, 30, 600_000);
    try {
      const { func, auth } = await body(req);
      if (typeof func !== "string" || !Array.isArray(auth))
        throw new Error("func and auth are required");
      const { vault, accountWasmHash, usd, confidential } = deployments();
      const { hash } = await sponsor(sponsorKey, func, auth, {
        vault,
        accountWasmHash,
        tokens: [usd.contract, Asset.native().contractId(env.passphrase)],
        confidential: confidential && Object.values(confidential.tokens),
      });
      return reply(res, 200, {
        success: true,
        data: { hash, status: "confirmed" },
      });
    } catch (error) {
      return reply(res, 400, {
        success: false,
        error: (error as Error).message,
      });
    }
  }
  reply(res, 404, { error: "not found" });
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    let file = join(dist, normalize(url.pathname));
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile())
      file = join(dist, "index.html");
    if (!existsSync(file))
      return reply(res, 404, {
        error: 'Web app not built. Run "npm run build" in web/.',
      });
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    });
    createReadStream(file).pipe(res);
  } catch (error) {
    reply(res, (error as { status?: number }).status ?? 400, {
      error: (error as Error).message,
    });
  }
}).listen(env.port, () => console.log(`[api] http://localhost:${env.port}`));
