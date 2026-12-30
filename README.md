# Xavier

**Built for Stellar Protocol 30.** Soroban Rust SDK 30.0.0 and Stellar CLI 30.0.1. The post-quantum role accounts verify ML-DSA-65 signatures with a Protocol 30 host function.

**Live app:** https://xavier-rorf.onrender.com/app · **Demo video:** https://youtu.be/buJQDO_TcNM

**A vault run by agents that cannot choose position sizes or withdraw your money.** The contract sets the size, a second agent can veto new risk, and every decision is sealed on chain.

A delta-neutral funding vault on Stellar. Deposit USDC and receive xvUSD. The vault holds crypto test tokens (BTC, ETH, XLM), shorts the same amount on [Noether](https://noether.exchange), and keeps the funding that leveraged longs pay. Deposits are open at any time, and positions stay open while funding is worth it. You can also send your vault shares with the amount hidden.

Runs on Stellar testnet: see [proof on testnet](#proof-on-testnet) and the [contract addresses](#testnet-contracts).

## Proof on testnet

**Tried on testnet (29 December 2026):** the Strategist proposed an ETH hedge, the Sentinel approved it and the vault executed it in under two minutes. Transactions: [deposit](https://stellar.expert/explorer/testnet/tx/7da45a227f22643031db5f1a56340e3b220ef0210cb0d15a09c2f178bb821740), [propose](https://stellar.expert/explorer/testnet/tx/58e1eb47a177f7498d10d03b30f10d2298c0ce3cc227be79d56022a1952d8b6e), [approve](https://stellar.expert/explorer/testnet/tx/096802550a387a7801e14955269606a7038a79ab48b52a9abe7b896d44f288c2), [execute](https://stellar.expert/explorer/testnet/tx/06f71609bdafd6a208391776dc3cdd915d40d75f95f79b46d22f4181c314a1d4).

**Withdrawal with the position open (29 December 2026):** 5 xvUSD returned 4.991 USDC ([transaction](https://stellar.expert/explorer/testnet/tx/7678b3f724b2e2603a767c890998539672580a7e13851ae1c677cbfdbe22efcd)).

**USDC from other chains over Circle CCTP (28 December 2026):** tested from Solana Devnet, Base Sepolia, Ethereum Sepolia and Arbitrum Sepolia. One EVM example and one Solana example are shown below, since the EVM chains use the same logic. Each sent 5 USDC to a passkey wallet.

| From | Source transaction | Arrived on Stellar |
| --- | --- | --- |
| Arbitrum Sepolia | [0xada0ca9d…](https://sepolia.arbiscan.io/tx/0xada0ca9dfd0b71c319798c205fef6cd780fd5d44f1e3c99ecfbd846b206de8b1) | [4.99935 USDC](https://stellar.expert/explorer/testnet/tx/6e330c6bcee4c8612577f0fd20e2deee811301b70b6da2640f448448263d0f62) |
| Solana Devnet | [fdz1c7nq…](https://explorer.solana.com/tx/fdz1c7nqAs6WiDVeRQ2zvi4JvZKSGvPtXui7EHRKBTSKofVPmdpQB5TEiDDnzLVxKhAXfn84GC4BxYERZz1xodn?cluster=devnet) | [4.9995 USDC](https://stellar.expert/explorer/testnet/tx/0212776c44db2a9e35102067e403a02dff43f2242d7fec6100ff8f4c29570af2) |

## The problem

Dollars held as stablecoins mostly sit idle. Meanwhile, traders who want leveraged exposure to crypto assets pay funding to keep those positions open. In principle anyone can collect that payment by holding the asset and shorting the same amount. In practice it means managing two positions, watching margin, rebalancing as prices move and knowing when the trade has stopped paying. Handing that job to a bot or a fund usually means trusting decisions you cannot check.

## The solution

Xavier does the two-sided trade inside a vault. Position sizes come from fixed on-chain rules, a separate Sentinel can veto new risk, and every decision is sealed on chain with a plain-English explanation.

**Who it is for first:** Stellar businesses, such as anchors, payment firms and DAO treasuries, that hold USDC they do not need right away and want to see why every trade happened. It is not for money that must be available at a guaranteed value.

Funding can turn negative and returns are not guaranteed.

## Demand: what similar products show

These figures show interest in this kind of product. They are not Xavier users: we have not measured demand for it.

| Product or network | Figure | As of | Source |
| --- | --- | --- | --- |
| Ethena USDe (synthetic dollar backed by hedged positions) | $5.08B TVL | 30 Dec 2026 | [DefiLlama](https://defillama.com/protocol/ethena-usde) |
| Neutral Trade (delta-neutral vaults on Solana) | $17.4M TVL, down about 12% in 30 days | 30 Dec 2026 | [DefiLlama](https://defillama.com/protocol/neutral-trade) |
| DeFindex, largest USDC vault on Stellar | 18.6M USDC at 5.14% APY | 5 Nov 2026 | [WhaleHub](https://whalehub.io/blog/stellar-defi-yields-november-2026) |
| Blend (lending on Stellar) | 20,100 average monthly active addresses | Q1 2026 | [Blockworks](https://app.blockworks.com/report/state-of-stellar-q1-2026) |

**What this means for Xavier:** Stellar users already put USDC to work, so Xavier has to compete with those rates. By our earnings table, average funding needs to be about 8% a year to match 5.14% after the proposed fee, before trading costs.

## How it works

1. At any time, you deposit USDC and receive xvUSD at the current value per share.
2. The **Strategist** watches funding rates and opens a market when the rules call for it.
3. It asks the vault to sync a market. The contract computes the size from fixed rules; the agent cannot choose it.
4. Opening waits for the **Sentinel**, a separate process with its own key and price source. It can approve, veto or pause. It cannot move funds. Its account also needs a [threshold signature](docs/PQ.md#threshold-signatures), from a key it shares with the Strategist and publisher, on the same server, so its independence does not protect against that server being compromised.
5. Execution buys the asset on the spot desk and opens a short of the same size on Noether, in one transaction.
6. Every proposal, approval, veto and execution is sealed into an on-chain hash chain. The explanation text is stored off chain and its sha256 is sealed, so edits are detectable. With `PINATA_JWT` set, the text is also pinned to IPFS so it survives a restart.
7. A position stays open until funding falls below the exit rate, then it is closed. If the vault outgrows it, the Strategist closes it so it reopens bigger, at most once a day per market and only when that deploys at least 20% more of the vault.
8. You can withdraw at any time. With positions open, see below.

Closing needs no approval. Anyone can call `protect` to top up a short whose margin has thinned.

### Withdrawing with positions open

`withdraw_early` unwinds your share of every open pair in one transaction: it sells that share of the spot, closes that share of the short and adds your share of the idle dollars. You pay the trading costs. It needs a signed price under 60 seconds old for each open market, within the price band of the vault's oracle.

Noether keeps at least 10 USDC of collateral in a position. If your slice would leave less, the whole pair closes. You still get only your share, and you pay the full cost of closing. The strategist may reopen it, which costs everyone the opening fees.

### Noether's USDC

Noether's testnet perps take their own USDC, not Circle's. The vault swaps the two one for one with a reserve it holds, funded on `/app`. On close, a loss moves to the reserve owner's buffer, a profit is paid from it, and anything the buffer cannot cover is recorded as owed. The reserve is never counted in the share price.

### Funding rates

Noether's contracts have no call that returns the funding rate. The keeper reads it from the `funding_applied` events Noether's market emits, through Stellar RPC, and posts it to the vault, which puts money in the best-funded market first. The Sentinel reads the events separately and vetoes a rate that does not match. Both rely on the RPC server and on Noether's market.

A market needs at least 5% a year and a fresh rate. Each takes up to its cap, or the smallest workable position if that is more, so a small deposit goes to a single market. Equal rates are taken in the order BTC, ETH, XLM. An open position is not moved to a better rate until it closes.

### What the Sentinel checks

It vetoes a proposal to open if any of these is true:

- the on-chain price is more than 6% from CoinGecko, or CoinGecko has no recent price
- the price has moved more than 0.75% since the proposal
- the share price is more than 3% below the peak it has seen
- the position is larger than the market is allowed
- funding is below the entry level, or Noether's rate is missing or does not match the published one

With `OPENROUTER_API_KEY` set, a model can add a veto but cannot overturn one. The Sentinel pauses the vault if the share price falls more than 6% below the peak it has seen since it started.

## How the oracle works

The vault prices assets through a read-only price feed contract (`contracts/price-feed`). Nobody can publish a price to it. It reads three independent oracles on chain:

- **Reflector**, a SEP-40 oracle. Its value counts only if it is no older than 15 minutes.
- **RedStone**, through its multi-feed adapter. Its value counts only if it is no older than 26 hours, because RedStone writes on a price move or a slow heartbeat.
- **Chainlink**, through its data feeds proxy. Its value counts only if it is no older than 26 hours, for the same reason.

Each oracle's price is converted to 14 decimals, and an oracle with no value, a zero value, or a stale value is dropped.

The feed then decides what price to return:

- **Three prices:** the middle one is returned if any two of them are within 2% of each other.
- **Two prices:** their average is returned if they are within 2% of each other.
- **Fewer than two prices, or no two that agree:** no price is returned.

The 2% gap is measured against the lower of the two prices. The returned price is stamped with the ledger's current time, not the time the oracles reported.

When the feed returns no price, deposits, early withdrawals and position changes stop. Plain withdrawals still work.

The Sentinel's CoinGecko check is separate. It is not an input to the oracle. The Sentinel compares the on-chain price with CoinGecko's price and vetoes a proposal if they differ by more than 6%.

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
| Slippage limit | 0.5% |
| Proposal expires after | 15 minutes |
| Oldest price or funding rate accepted | 30 minutes |
| Smallest deposit | 1 USDC |
| Spot desk fee | 0.05% |
| Cap per market | 40% of the dollars outside the buffer, highest funding first |

A market can take more than its cap when that is what the smallest position needs, or when the remainder is too small to open another.

The vault needs to hold about 44 USDC before anything opens. The app warns before a deposit that would sit idle, and before a withdrawal that would close a whole position.

## What it could earn

About 71% of the vault can be hedged (95% outside the buffer, divided by 1.33 for spot plus short margin). The figures below are arithmetic, not a track record or forecast. They assume every dollar outside the buffer stays deployed, and leave out trading fees, price spreads and time out of the market.

| Average annual funding | Before the fee | After the proposed fee |
| --- | --- | --- |
| 5% (the lowest rate at which the vault opens) | 3.6% | 3.2% |
| 10% | 7.1% | 6.4% |
| 20% | 14.3% | 12.8% |

Low funding is the bad case: trading costs can exceed what a short-lived position earns. A position stays open while funding is above 0%, and can lose money if funding turns negative before it is closed.

## Proposed fee

10% of profits, with nothing charged when there is no profit. **This is not implemented in the contracts**: today the vault takes no fee.

## The web app

| Page | What it is |
| --- | --- |
| `/` | Homepage: the idea, how money moves, an earnings illustration and the risks |
| `/app` | Passkey wallet, deposit and withdraw, CCTP transfers, vault view, chat, decision ledger |
| `/docs` | User guide and developer access |

## Ask Xavier

The chat is a [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/overview) agent that streams its replies. It reads the vault and balances, and can propose a deposit, withdrawal, send, or any private xvUSD step. It cannot sign or send: the graph pauses, the site shows a confirmation card, and nothing moves until you confirm and sign with your passkey. For a private send you type the recipient and amount into the card, so the model never sees them (anything typed into the chat box does reach it).

It needs `OPENROUTER_API_KEY`; without it the chat only gives fixed answers. Actions need a passkey wallet. Chats are saved in your browser, separately for each wallet, so you can reopen them, start a new one or reply to an earlier answer. When you continue a chat after a server restart, recent messages are sent back so the agent has context.

## Deposit from another chain

USDC on Solana Devnet, Base Sepolia, Ethereum Sepolia or Arbitrum Sepolia can reach a passkey wallet through Circle CCTP.

1. Get test USDC from https://faucet.circle.com and gas on the source chain: test ETH, or devnet SOL from https://faucet.solana.com.
2. In the app, sign in with your passkey (or, inside a wallet browser where passkeys don't work, paste your Stellar address), then use **Bring USDC from another chain** with an EVM wallet in the same browser. For Solana, choose **Solana Devnet** and use a Solana wallet such as Phantom (on a phone, open the site inside its browser).
3. The app's backend waits for Circle's attestation and completes the transfer on Stellar.
4. Deposit the USDC.

The burn names Circle's `CctpForwarder` as recipient and caller, with your Stellar address in the hook data, so the backend can finish the transfer but cannot redirect it. There is no route back to the source chain.

## Extras

The vault works without understanding any of these.

- **Role accounts:** Ed25519, ML-DSA-65 (post-quantum) and a threshold signature ([details](docs/PQ.md))
- **Private transfers:** hidden xvUSD amounts that the operator's auditor key can read. A private balance can become unspendable in some cases ([details](docs/PRIVATE.md))
- **x402:** agents pay per request ([details](docs/X402.md))
- **MCP server:** read the vault and prepare transactions ([details](docs/MCP.md))

## What is real and what is a stand-in

| Part | Status |
| --- | --- |
| Vault, xvUSD (SEP-41), sizing, veto, decision seal | Real Soroban contracts |
| Passkey smart wallet | OpenZeppelin smart account through `smart-account-kit` |
| Gasless deposits | A sponsor account in the API pays fees for wallet creation, vault actions, token sends from smart wallets and private transfer actions |
| USDC | Circle's testnet USDC |
| BTC, ETH, XLM | **Test assets** issued by the deploy script |
| Spot market | **Stand-in**: an oracle-priced desk selling from inventory |
| Perp market | **Noether testnet.** Its USDC is swapped from a project-funded reserve |
| Funding rate | Read from Noether's on-chain events, posted by the publisher |
| Asset prices | Reflector, RedStone and Chainlink, read on chain. Any two that are fresh and within 2% give a price |
| Sentinel reference | CoinGecko: bitcoin, ethereum and stellar |
| USDC from other chains | Real Circle CCTP testnet transfers |

## Requirements

- Node 22.12 or later
- Rust through rustup (the toolchain file selects the version and wasm target)
- [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1
- A browser with passkey support

## How to run

With the [requirements](#requirements) installed, deploy your own copy to testnet. The committed contract IDs and `threshold-*` files belong to the hosted deployment, so remove them and create your own keys:

```sh
rm -f deployments.json threshold-*.json threshold-*.age
```

In a `.env` file at the repository root, set `FROST_ADMIN_AGE_IDENTITY` and `FROST_AGENTS_AGE_IDENTITY` to two different random passwords of at least 32 characters, and save them. Then:

```sh
(cd services && npm ci && npm run frost:keygen)
./run.sh
```

The first run stops and prints an address to fund with 5 testnet USDC from https://faucet.circle.com (choose Stellar Testnet). Then run `./run.sh` again, without deleting anything.

`./run.sh` builds the contracts, deploys to testnet if `deployments.json` is missing, and starts the web app at http://localhost:8787 with the keeper, Strategist and Sentinel. Deploy writes account secrets to `.env` (never commit it), and contract IDs to `deployments.json` and `DEPLOYMENTS.md`.

Then:

1. **Create passkey wallet** and get Noether's test USDC from https://testnet.noether.exchange/faucet.
2. Fund the reserve on `/app`.
3. **Deposit**. The Strategist then opens a position.

Add `OPENROUTER_API_KEY` to `.env` for model-written explanations and free-form chat. Other settings are optional; see [.env.example](.env.example).

### With Docker

Docker replaces the requirements above apart from the browser. It builds everything, creates its own keys and deploys your own copy to testnet:

```sh
docker compose up --build
```

The first run stops and prints an address to fund with testnet USDC from https://faucet.circle.com (choose Stellar Testnet). Then run `docker compose up` again and open http://localhost:8787. Keys and contract IDs are kept in a Docker volume.

## Deploy it online

See [DEPLOY.md](DEPLOY.md): contracts are deployed by a GitHub Actions workflow and the app runs on Render.

## Stellar Registry

After deploying, give the contracts names:

```sh
cargo install --locked stellar-registry-cli --version 0.3.3
./scripts/registry.sh
```

They are registered as `unverified/xavier-vault`, `-price-feed` and `-spot-desk`. Set `REGISTRY_PREFIX` if a name is taken.

## Tests

```sh
cargo test                                                  # contracts
cargo test --manifest-path pq-account/Cargo.toml             # post-quantum account
cargo test --manifest-path threshold-account/Cargo.toml      # threshold account
cd services && npm test && npm run typecheck
```

The contract tests run against a stand-in for Noether. The interface test checks that every call the services encode matches the compiled contracts.

## Layout

```
contracts/      common, price-feed, spot-desk, vault
confidential/   confidential token, verifier, auditor
pq-account/     Ed25519 + ML-DSA-65 role account
threshold-account/  role account that also needs the threshold signature
services/       deploy, keeper, strategist, sentinel, API, sponsor, x402, MCP
web/            homepage, app, docs
scripts/        builds, registry
.github/        deploy and check workflows
```

## Testnet setup and mainnet plan

These risks come from the testnet setup. The mainnet column is a plan and is not built yet.

| On testnet today | Risk | Plan for mainnet |
| --- | --- | --- |
| An oracle-priced spot desk stands in for a DEX | Its admin can withdraw what it holds, and a late price update can be traded against | Replace the desk with a Stellar DEX such as Soroswap or Aquarius, with price limits checked against the oracle |
| Noether uses its own test USDC, swapped from a project-funded reserve | A short's gain is paid only up to the buffer, and the rest is recorded as owed | Confirm Noether takes Circle USDC on mainnet, then remove the reserve swap |
| BTC, ETH and XLM are test assets issued by the deploy script | The issuer key can mint them and sell them to the desk | Use real tokens |
| Role key shares sit in one encrypted file per key, with passwords held by the server and GitHub | Whoever holds a password holds that key | Split shares across separate servers and providers, and keep the secrets off GitHub |

## Security and limitations

Not audited. Read [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for roles and risks, and [docs/AUDIT_READINESS.md](docs/AUDIT_READINESS.md) for audit status.

### Keys and trust

- The spot desk stands in for a DEX, so its admin stocks it and can withdraw any token it holds, including the dollars the vault paid for spot. That would leave positions unable to close. The mainnet plan replaces it with a Stellar DEX.
- The publisher key sets funding rates. It cannot set prices.
- `MASTER_SECRET` alone cannot act as a role, because each role also needs a [threshold signature](docs/PQ.md#threshold-signatures). It still controls the classic accounts, including the sponsor and the test asset issuer (which can mint assets and sell them to the spot desk), and the confidential auditor key unless `AUDITOR_SEED` is set.

### Withdrawals and availability

- While no two of the three oracles are fresh and agree, deposits, early withdrawals and position changes stop. Plain withdrawals still work.
- Plain withdrawals happen only when the vault holds dollars alone.
- Withdrawing with positions open costs more, and depends on Noether and a fresh signed price. Resizing closes and reopens a position, which costs trading fees. Caps still apply, so deposits can sit in dollars when only one market pays enough.
- Early withdrawal across every open market has not been measured against network transaction limits.

### Prices

- RedStone and Chainlink write on a price move or a slow heartbeat, so their values may be up to 26 hours old. With Reflector down, the price comes from those two.
- The spot desk trades at Reflector's last price, so a late update can be traded against.
- If the Sentinel cannot reach its price source, it vetoes new risk.

### Not built yet

- **The hedge has limits.** A short's gain reaches depositors only up to the project-funded buffer. Gains above it are recorded as owed, and someone who withdraws before they are paid gives up their share.
- **No fee in the contracts.** The proposed profit fee is not built. x402 payments go into the vault.
- **Funding rates rest on one source.** They come from Noether's events, read off chain, not from a contract call.
- **Risk disclosure is thin.** The app does not ask users to accept the risks at deposit.

## Path to mainnet

This is a proposed sequence, not a commitment. It depends first on Noether launching on mainnet.

1. **Noether mainnet.** Confirm it takes Circle USDC, so the reserve swap can be removed.
2. **Real spot and assets.** On testnet, an oracle-priced desk stands in for spot liquidity. On mainnet, the vault would trade real tokens through a Stellar DEX such as Soroswap or Aquarius. That is not built, and it needs price limits checked against the oracle: today buys pay the desk's quote, and the sell limit is measured from that quote, which would not protect against a thin or manipulated pool.
3. **Security review.** Audit the vault, the Noether integration and the post-quantum accounts.
4. **Key custody.** Move role keys to hardware or a managed signer and document rotation.
5. **Capped pilot.** Launch with total and per-user deposit caps.
6. **Disclosure and incident plan.** Show risks at deposit, get a jurisdiction review and name who can pause.

For the threshold keys, the plan is to:

- Split the shares across separate servers and providers, with no single login controlling the three needed to sign.
- Run key generation across those servers, so none ever holds all the shares.
- Have each server check an action before signing its part.
- Keep the share secrets off GitHub.

## Testnet contracts

These match [`deployments.json`](deployments.json). Transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md). The four role accounts require three signatures: Ed25519, ML-DSA-65 and a threshold signature.

| Contract | Address |
| --- | --- |
| Vault | [`CCJ37CWRMS6NLU6XWMDL2WKTBNVWPNNJMZ3KXBMOIOT3TV4ZZCMKTWTV`](https://stellar.expert/explorer/testnet/contract/CCJ37CWRMS6NLU6XWMDL2WKTBNVWPNNJMZ3KXBMOIOT3TV4ZZCMKTWTV) |
| Price feed | [`CBREPWK6KFHQUF6IOF7MEY4PNTKRNMORFBOSRWJPCKZWV2NKYSZBIWJJ`](https://stellar.expert/explorer/testnet/contract/CBREPWK6KFHQUF6IOF7MEY4PNTKRNMORFBOSRWJPCKZWV2NKYSZBIWJJ) |
| Spot desk | [`CAFWOH3SIUJRH3L5RSY36RNEOOMQS2RCHJXCFDDFZ6YDH43QZ3TWVFCT`](https://stellar.expert/explorer/testnet/contract/CAFWOH3SIUJRH3L5RSY36RNEOOMQS2RCHJXCFDDFZ6YDH43QZ3TWVFCT) |
| Confidential xvUSD | [`CBIJVLSJ5Q4ZORRVBGTS7KNJVDBYPNW6A5SYVLG5AU7FUEICD72GJ4DQ`](https://stellar.expert/explorer/testnet/contract/CBIJVLSJ5Q4ZORRVBGTS7KNJVDBYPNW6A5SYVLG5AU7FUEICD72GJ4DQ) |
| Confidential verifier | [`CDMC54X5AHVYWGOFRNONSKPT3VBQWE2RDFV3X4BEP5NPHSL4FS6QU6SX`](https://stellar.expert/explorer/testnet/contract/CDMC54X5AHVYWGOFRNONSKPT3VBQWE2RDFV3X4BEP5NPHSL4FS6QU6SX) |
| Confidential auditor | [`CD2KAHACE35ZQH7YSQDY4SBL37NBGFPLOTCSI3UCDBKKHIWS376DBH6Q`](https://stellar.expert/explorer/testnet/contract/CD2KAHACE35ZQH7YSQDY4SBL37NBGFPLOTCSI3UCDBKKHIWS376DBH6Q) |
| Admin account | [`CDYJUPKAH3FRSPSRIUYAMWE3O33W2JB76YJFVQQBECC27U3UJC3OKWSM`](https://stellar.expert/explorer/testnet/contract/CDYJUPKAH3FRSPSRIUYAMWE3O33W2JB76YJFVQQBECC27U3UJC3OKWSM) |
| Strategist account | [`CCRSDPAUIW4IAX6ZVQJPEGISOATAAPJ6GJNUFJFPJ4K2SWAVTCW47QYK`](https://stellar.expert/explorer/testnet/contract/CCRSDPAUIW4IAX6ZVQJPEGISOATAAPJ6GJNUFJFPJ4K2SWAVTCW47QYK) |
| Sentinel account | [`CB7LZL765UDWQIF6Z47OCPDQP4F5NODQTCCIK26L3GFMBC2LC7HZRMV7`](https://stellar.expert/explorer/testnet/contract/CB7LZL765UDWQIF6Z47OCPDQP4F5NODQTCCIK26L3GFMBC2LC7HZRMV7) |
| Publisher account | [`CDTEQJYA73LSL6WQ3QBY25SDWQGNWPW62SYUTLR35UK4TSYYHEPQ5227`](https://stellar.expert/explorer/testnet/contract/CDTEQJYA73LSL6WQ3QBY25SDWQGNWPW62SYUTLR35UK4TSYYHEPQ5227) |
| BTC test asset | [`CAY4BZSO5GS4K5MAKRJLSRMYA3N2M7RZ4KEAA5IDYNWJ452UQ2X2YKOM`](https://stellar.expert/explorer/testnet/contract/CAY4BZSO5GS4K5MAKRJLSRMYA3N2M7RZ4KEAA5IDYNWJ452UQ2X2YKOM) |
| ETH test asset | [`CA6ZDWT4HWBLFSZJ3JZ4QPPF7Q5RBPDLIIUM6D5HN7BI7RCOTYBK6KVG`](https://stellar.expert/explorer/testnet/contract/CA6ZDWT4HWBLFSZJ3JZ4QPPF7Q5RBPDLIIUM6D5HN7BI7RCOTYBK6KVG) |
| XLM test asset | [`CBTQPVS5HMYLPS7MNVYFV67WEVIBZ55TIRCB2PO54VWKHH4U4T6QILA2`](https://stellar.expert/explorer/testnet/contract/CBTQPVS5HMYLPS7MNVYFV67WEVIBZ55TIRCB2PO54VWKHH4U4T6QILA2) |
| USDC (Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Noether router | [`CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG`](https://stellar.expert/explorer/testnet/contract/CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG) |
| Noether test USDC | [`CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4`](https://stellar.expert/explorer/testnet/contract/CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4) |
| Passkey WebAuthn verifier | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |
