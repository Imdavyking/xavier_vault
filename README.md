# Xavier

A delta-neutral funding vault on Stellar. Deposit USDC and receive xvUSD. The vault holds crypto test tokens (BTC, ETH, XLM, SOL), shorts the same amount on [Noether](https://noether.exchange), and keeps the funding that leveraged longs pay. It runs in rounds. You can also send your vault shares with the amount hidden.

## Testnet contracts

Transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md). The addresses below need a fresh deployment to match the current code.

| Contract | Address |
| --- | --- |
| Vault and xvUSD token | [`CBOJD2UDBA434A3V3SSD7BXFOKV6PRIW6HP27GXCR37KLLBVF2HZXWPW`](https://stellar.expert/explorer/testnet/contract/CBOJD2UDBA434A3V3SSD7BXFOKV6PRIW6HP27GXCR37KLLBVF2HZXWPW) |
| Price feed | [`CAZBT7QMKXSVSTEE7R7JJYPDWZRWAM4YT5ANWYXI3K7RSALVRTMO35TM`](https://stellar.expert/explorer/testnet/contract/CAZBT7QMKXSVSTEE7R7JJYPDWZRWAM4YT5ANWYXI3K7RSALVRTMO35TM) |
| Spot desk | [`CALDEUYP5YWCLQ6BFJG3HQJMZRSQRJP4GPKZQ6KCGWWHLOLE35A6CXIH`](https://stellar.expert/explorer/testnet/contract/CALDEUYP5YWCLQ6BFJG3HQJMZRSQRJP4GPKZQ6KCGWWHLOLE35A6CXIH) |
| Confidential xvUSD | [`CD4DYMXNHZIBQ34IH6WTQGTE6AUV5VFPG3QHUBU44PZWA5DYFOUC57XD`](https://stellar.expert/explorer/testnet/contract/CD4DYMXNHZIBQ34IH6WTQGTE6AUV5VFPG3QHUBU44PZWA5DYFOUC57XD) |
| Confidential verifier | [`CC5IYEOILIG6NDKXOGZAOHEPEZ3KGL57G2WEE4DRDPZULB3T37SM4FP4`](https://stellar.expert/explorer/testnet/contract/CC5IYEOILIG6NDKXOGZAOHEPEZ3KGL57G2WEE4DRDPZULB3T37SM4FP4) |
| Confidential auditor | [`CDCILDBHFO3ZJMSW3DOHC7ER7JQJ5ZGJSV5XGB6MPEDEO5GN6U5NENBC`](https://stellar.expert/explorer/testnet/contract/CDCILDBHFO3ZJMSW3DOHC7ER7JQJ5ZGJSV5XGB6MPEDEO5GN6U5NENBC) |
| Admin account (post-quantum) | [`CDOSWDOXO6ZLS5O2IEPERIQIQGRFTZ5445ZRNZRLNK7S52OSWRZTYUPW`](https://stellar.expert/explorer/testnet/contract/CDOSWDOXO6ZLS5O2IEPERIQIQGRFTZ5445ZRNZRLNK7S52OSWRZTYUPW) |
| Strategist account | [`CBUFK5JAHFTSTPKI7NQ4TNQEY7N2MQTWPVCK3KNDI4NQB7LG4V7YHUV4`](https://stellar.expert/explorer/testnet/contract/CBUFK5JAHFTSTPKI7NQ4TNQEY7N2MQTWPVCK3KNDI4NQB7LG4V7YHUV4) |
| Sentinel account | [`CA2GBURRPAXP5SWETXTWXIGQ3J7ICHU7R375ISQLI7KCW3UOUFLROHCM`](https://stellar.expert/explorer/testnet/contract/CA2GBURRPAXP5SWETXTWXIGQ3J7ICHU7R375ISQLI7KCW3UOUFLROHCM) |
| Publisher account | [`CBRTIH7M76QN4WFFZOMRC5U442NYD5WRK6OS4YBDOUBRY7Q7DGU4HIMJ`](https://stellar.expert/explorer/testnet/contract/CBRTIH7M76QN4WFFZOMRC5U442NYD5WRK6OS4YBDOUBRY7Q7DGU4HIMJ) |
| XAU test asset (current deployment, before the crypto markets) | [`CBBWINUJPUSD45SACP2RKISKCA53H3PEABBBDOT664JWTI76K4K3QJKE`](https://stellar.expert/explorer/testnet/contract/CBBWINUJPUSD45SACP2RKISKCA53H3PEABBBDOT664JWTI76K4K3QJKE) |
| SPY test asset | [`CAX64HPBAA2HH2LIVJPQCPR45O3MCR2P22PG2RLJQID7SGECMV33V55X`](https://stellar.expert/explorer/testnet/contract/CAX64HPBAA2HH2LIVJPQCPR45O3MCR2P22PG2RLJQID7SGECMV33V55X) |
| AAPL test asset | [`CBLX2XHLNDP74I4CPMLW7KXHLYBTWKI4TBG5VXECSOKNLWEELRDW6ZV2`](https://stellar.expert/explorer/testnet/contract/CBLX2XHLNDP74I4CPMLW7KXHLYBTWKI4TBG5VXECSOKNLWEELRDW6ZV2) |
| USDC (Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

## The problem

Dollars held as stablecoins mostly sit idle. Meanwhile, traders who want leveraged exposure to crypto assets pay funding to keep those positions open. In principle anyone can collect that payment by holding the asset and shorting the same amount. In practice it means managing two positions, watching margin, rebalancing as prices move and knowing when the trade has stopped paying. Handing that job to a bot or a fund usually means trusting decisions you cannot check.

## The solution

Xavier does the two-sided trade inside a vault. Position sizes come from fixed on-chain rules, a separate Sentinel can veto new risk, and every decision is sealed on chain with a plain-English explanation.

**Who it is for:** people who want a dollar position that earns from leverage demand without betting on the price of the asset, and who want to see why every trade happened.

Testnet only. Funding can turn negative and returns are not guaranteed.

## How it works

1. At any time, you deposit USDC and receive xvUSD at the current value per share.
2. The **Strategist** watches funding rates and opens a market when the rules call for it.
3. It asks the vault to sync a market. The contract computes the size from fixed rules; the agent cannot choose it.
4. Opening waits for the **Sentinel**, a separate process with its own key and price source. It can approve, veto or pause. It cannot move funds.
5. Execution buys the asset on the spot desk and opens a short of the same size on Noether, in one transaction.
6. Every proposal, approval, veto and execution is sealed into an on-chain hash chain. The explanation text is stored off chain and its sha256 is sealed, so edits are detectable.
7. A position stays open until funding falls below the exit rate, then it is closed. If the vault outgrows it, the Strategist closes it so it reopens bigger, at most once a day per market and only when that deploys at least 20% more of the vault.
8. You can withdraw at any time. With positions open, see below.

Closing needs no approval. Anyone can call `protect` to top up a short whose margin has thinned.

### Withdrawing with positions open

`withdraw_early` unwinds your share of every open pair in one transaction: it sells that share of the spot, closes that share of the short and adds your share of the idle dollars. You pay the trading costs. It needs a signed price under 60 seconds old for each open market, within the price band of the vault's oracle.

Noether keeps at least 10 USDC of collateral in a position. If your slice would leave less, the whole pair closes. You still get only your share, and you pay the full cost of closing. The strategist may reopen it, which costs everyone the opening fees.

### Noether's USDC

Noether's testnet perps take their own USDC, not Circle's. The vault swaps the two one for one with a reserve it holds, funded on `/app`. On close, a loss moves to the reserve owner's buffer, a profit is paid from it, and anything the buffer cannot cover is recorded as owed. The reserve is never counted in the share price.

### Funding rates

Noether's contracts have no call that returns the funding rate. The keeper reads it from the `funding_applied` events in [Noether's public API](https://docs.noether.exchange) and posts it to the vault, which puts money in the best-funded market first. The Sentinel reads the API separately and vetoes a rate that does not match. Both rely on that one API.

A market needs at least 5% a year and a fresh rate. Each takes up to its cap, or the smallest workable position if that is more, so a small deposit goes to a single market. Equal rates are taken in the order BTC, ETH, XLM, SOL. An open position is not moved to a better rate until it closes.

## Post-quantum signatures

The admin, strategist, Sentinel and price publisher are each a contract account (`pq-account/`) that accepts an authorization only with **both** an Ed25519 signature and an ML-DSA-65 (FIPS 204) signature, verified on chain by the Protocol 30 host function. Each role has its own ML-DSA seed, derived from `MASTER_SECRET` or, without one, generated at random.

```bash
cargo test --manifest-path pq-account/Cargo.toml
./scripts/build-pq.sh && (cd services && npm run pq:smoke)   # testnet, Friendbot only
```

What this does not cover: transaction envelopes (fee payment) are still Ed25519, as are user passkey wallets and the classic account that issues the test assets. Building needs Stellar CLI 30.0.1.

## Sizing rules

| Rule | Value |
| --- | --- |
| Dollar buffer | 5% |
| Short margin | 33.33% (about 3x) |
| Protect below | 15% margin |
| Smallest position | 10 USDC of margin |
| Open when funding is at least | 5% a year |
| Close when funding is below | 0% |
| Price move allowed before execution | 1% |
| Cap per market | 40% of the vault, highest funding first |

A position needs about 44 USDC deposited. Below that nothing opens.

## The web app

| Page | What it is |
| --- | --- |
| `/` | Homepage: the idea, how money moves, an earnings illustration and the risks |
| `/app` | Passkey wallet, deposit and withdraw, CCTP transfers, vault view, chat, decision ledger |
| `/docs` | User guide and developer access |

## What is real and what is a stand-in

| Part | Status |
| --- | --- |
| Vault, xvUSD (SEP-41), sizing, veto, decision seal | Real Soroban contracts |
| Passkey smart wallet | OpenZeppelin smart account through `smart-account-kit` |
| Gasless deposits | A sponsor account in the API pays fees for wallet creation and vault actions only |
| USDC | Circle's testnet USDC |
| BTC, ETH, XLM, SOL | **Test assets** issued by the deploy script |
| Spot market | **Stand-in**: an oracle-priced desk selling from inventory |
| Perp market | **Noether testnet.** Its USDC is swapped from a project-funded reserve |
| Funding rate | Read from Noether's API, posted by the publisher |
| Asset prices | Published by this project from public quotes. `PRICE_MODE=sim` simulates them |
| Sentinel reference | CoinGecko: bitcoin, ethereum, stellar and solana |
| USDC from other chains | Real Circle CCTP testnet transfers |

## Ask Xavier

The chat is a [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/overview) agent that streams its replies. It reads the vault and balances, and can propose a deposit, withdrawal, send, or any private xvUSD step. It cannot sign or send: the graph pauses, the site shows a confirmation card, and nothing moves until you confirm and sign with your passkey. For a private send you type the recipient and amount into the card, so the model never sees them (anything typed into the chat box does reach it).

It needs `OPENROUTER_API_KEY`; without it the chat only gives fixed answers. Actions need a passkey wallet. Chats are saved in your browser, separately for each wallet, so you can reopen them, start a new one or reply to an earlier answer. When you continue a chat after a server restart, recent messages are sent back so the agent has context.

## Private transfers

xvUSD can be sent with the amount hidden, through OpenZeppelin's [confidential token](https://docs.openzeppelin.com/stellar-contracts/tokens/confidential/confidential). It has a wrapper contract: you move funds in, send privately with a zero-knowledge proof made in your browser, and the recipient moves them out. The vault and public xvUSD are unchanged.

Turn on **Private** under **Send to another address** in the app. To add the wrapper to an existing deployment, run the **Deploy confidential tokens** workflow, or locally `./scripts/build-confidential.sh && (cd services && npm run deploy:confidential)`, then redeploy the site.

- **Hidden:** private balances and the amounts of private sends. **Public:** both addresses, the timing, and amounts moved in or out.
- The operator's auditor key (derived from `MASTER_SECRET` or `AUDITOR_SEED`) can read every private amount.
- Both sides must turn on the private balance first.
- Keys come from the passkey's WebAuthn PRF output, so the browser and authenticator must support it.
- The balance is rebuilt from network events, which the RPC keeps for about 7 days. A new browser, cleared site data, or a week away while receiving funds can leave the private balance unspendable until an event indexer is added.
- Testnet only. The proofs are not fully zero-knowledge yet.

## Deposit from another chain

USDC on Solana Devnet, Base Sepolia, Ethereum Sepolia or Arbitrum Sepolia can reach a passkey wallet through Circle CCTP.

1. Get test USDC from https://faucet.circle.com and gas on the source chain: test ETH, or devnet SOL from https://faucet.solana.com.
2. In the app, sign in with your passkey (or, inside a wallet browser where passkeys don't work, paste your Stellar address), then use **Bring USDC from another chain** with an EVM wallet in the same browser. For Solana, choose **Solana Devnet** and use a Solana wallet such as Phantom (on a phone, open the site inside its browser).
3. The app's backend waits for Circle's attestation and completes the transfer on Stellar.
4. Deposit the USDC.

The burn names Circle's `CctpForwarder` as recipient and caller, with your Stellar address in the hook data, so the backend can finish the transfer but cannot redirect it. There is no route back to the source chain.

## Deploy it online

See [DEPLOY.md](DEPLOY.md): contracts are deployed by a GitHub Actions workflow and the app runs on Render.

## Requirements

- Node 22.12 or later
- Rust through rustup (the toolchain file selects the version and wasm target)
- [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1
- A browser with passkey support

## How to run

Real testnet USDC cannot be minted, so the first run stops and prints an address to fund with 5 USDC from https://faucet.circle.com (Stellar Testnet). Run it again afterwards.

```sh
./run.sh
```

This builds the contracts, deploys to testnet on the first run, and starts the web app at http://localhost:8787 with the keeper, Strategist and Sentinel. Deploy writes account secrets to `.env` (never commit it), and contract IDs to `deployments.json` and `DEPLOYMENTS.md`.

Then:

1. **Create passkey wallet** and get Noether's test USDC from https://testnet.noether.exchange/faucet.
2. Fund the reserve on `/app`.
3. **Deposit**. The Strategist then opens a position.

Add `OPENROUTER_API_KEY` to `.env` for model-written explanations and free-form chat.

## Paid access for agents (x402)

Other agents can buy data with a signed token transfer, with no account or API key.

| Route | Price (USDC) | Returns |
| --- | --- | --- |
| `GET /api/x402/report` | 0.01 | Vault state, rules and recent decisions |
| `GET /api/x402/ask?q=` | 0.05 | An answer from Ask Xavier |

An unpaid request gets `402` with the price. This service verifies and submits the payment itself, and nothing is charged if the request fails. **Fees go into the vault, so they raise the value of xvUSD.** The same vault data is also free on the routes the web app uses; the paid routes show how an agent pays for it.

With the app running, try the sample buyer (it creates and funds its own testnet key):

```sh
cd services
npm run agent
npm run agent -- "What did the Sentinel last decide?"
```

The first deposit must happen before paid access opens.

## Stellar Registry

After deploying, give the contracts names:

```sh
cargo install --locked stellar-registry-cli --version 0.3.3
./scripts/registry.sh
```

They are registered as `unverified/xavier-vault`, `-price-feed` and `-spot-desk`. Set `REGISTRY_PREFIX` if a name is taken.

## MCP server

```json
{
  "mcpServers": {
    "xavier": { "command": "npm", "args": ["run", "--silent", "mcp", "--prefix", "/path/to/xavier/services"] }
  }
}
```

Tools: `get_vault`, `get_rules`, `get_decisions`, `get_balances`, `prepare_deposit`, `prepare_withdraw`. No tool can sign or submit. For a passkey wallet the prepare tools return a link that opens the approval screen. For a classic account they return unsigned XDR; the account needs a USDC trustline.

## Tests

```sh
cargo test                                                  # contracts
cd services && npm test && npm run typecheck
```

The contract tests run against a stand-in for Noether. The interface test checks that every call the services encode matches the compiled contracts.

## Trust and limitations

- Noether is the counterparty. If it cannot pay or is frozen, positions cannot close and money stays locked.
- Plain withdrawals happen only when the vault holds dollars alone.
- Withdrawing with positions open costs more, and depends on Noether and a fresh signed price. Resizing closes and reopens a position, which costs trading fees. Caps still apply, so deposits can sit in dollars when only one market pays enough.
- Early withdrawal across four open markets has not been measured against network transaction limits.
- When an exchange is closed, the last quote is re-published and counts as fresh.
- In live mode, if the Sentinel cannot reach its price source, it vetoes new risk.

## Product gaps

Everything below is still open.

- **No users or traction yet.** There are no live deposits and no published performance record.
- **No documented fee schedule.** The only fees described are x402 payments, which go into the vault.
- **Funding rates rest on one source.** They come from Noether's API, not from a contract call.
- **No real hedge value.** Noether runs on testnet with its own test USDC, swapped from a project-funded reserve.
- **Spot is a stand-in.** The spot desk quotes from inventory at an oracle price. It is not a market with depth.
- **Test assets.** BTC, ETH, XLM and SOL are issued by the deploy script.
- **Not yet run against Noether.** The contract tests use a stand-in.
- **Risk disclosure is thin.** The app does not ask users to accept the risks at deposit.
- **Sponsor spend has no per-user cap.**
- **Private balances depend on RPC history.** The RPC keeps events for about 7 days.

## Path to mainnet

This is a proposed sequence, not a commitment. It depends first on Noether launching on mainnet.

1. **Noether mainnet.** Confirm it takes Circle USDC, so the reserve swap can be removed.
2. **On-chain funding.** Read the rate from Noether directly, or have the Sentinel check it independently.
3. **Real spot and assets.** Replace the spot desk and test tokens with real markets and tokens.
4. **Security review.** Audit the vault, the Noether integration and the post-quantum accounts.
5. **Key custody.** Move role keys to hardware or a managed signer and document rotation.
6. **Capped pilot.** Launch with total and per-user deposit caps.
7. **Disclosure and incident plan.** Show risks at deposit, get a jurisdiction review and name who can pause.

## Layout

```
contracts/   common, price-feed, spot-desk, vault
services/    deploy, keeper, strategist, sentinel, API, sponsor, x402, MCP
web/         passkey wallet, vault view, chat, decision ledger
scripts/     build, registry
```
