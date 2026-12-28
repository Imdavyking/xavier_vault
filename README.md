# Xavier

**Live app:** https://xavier-rorf.onrender.com/app · **Demo video:** https://youtu.be/buJQDO_TcNM

**A vault run by agents that cannot choose position sizes or withdraw your money.** The contract sets the size, a second agent can veto new risk, and every decision is sealed on chain.

A delta-neutral funding vault on Stellar. Deposit USDC and receive xvUSD. The vault holds crypto test tokens (BTC, ETH, XLM), shorts the same amount on [Noether](https://noether.exchange), and keeps the funding that leveraged longs pay. Deposits are open at any time, and positions stay open while funding is worth it. You can also send your vault shares with the amount hidden.

> **Tried on testnet (28 December 2026):** the Strategist proposed an ETH hedge, the Sentinel approved it and the vault executed it in under two minutes. Transactions: [deposit](https://stellar.expert/explorer/testnet/tx/a101016032686a556365a3605d3b4cd2cfd97de0e7fefe52b421498c065c66db), [propose](https://stellar.expert/explorer/testnet/tx/49beed1712b3847eacf2709110f3c025a181ea96640338f0422d117644547994), [approve](https://stellar.expert/explorer/testnet/tx/0acf339209d68d51139e3634b216f3b3656a968a9934117538e979f857c43b04), [execute](https://stellar.expert/explorer/testnet/tx/78c40ec281b1096aa229f26fe5ffc8017f9ca2d88424d4f89e40b99633b92f4a).

**Withdrawal with the position open (28 December 2026):** 4 xvUSD returned 3.997 USDC ([transaction](https://stellar.expert/explorer/testnet/tx/98407478d2dab59133f9806b75177356add5543d2de1f8e16ead7408aae77dc2)).

**USDC from other chains over Circle CCTP (28 December 2026):** 5 USDC sent from each chain to a passkey wallet.

| From | Source transaction | Arrived on Stellar |
| --- | --- | --- |
| Arbitrum Sepolia | [0xada0ca9d…](https://sepolia.arbiscan.io/tx/0xada0ca9dfd0b71c319798c205fef6cd780fd5d44f1e3c99ecfbd846b206de8b1) | [4.99935 USDC](https://stellar.expert/explorer/testnet/tx/6e330c6bcee4c8612577f0fd20e2deee811301b70b6da2640f448448263d0f62) |
| Solana Devnet | [fdz1c7nq…](https://explorer.solana.com/tx/fdz1c7nqAs6WiDVeRQ2zvi4JvZKSGvPtXui7EHRKBTSKofVPmdpQB5TEiDDnzLVxKhAXfn84GC4BxYERZz1xodn?cluster=devnet) | [4.9995 USDC](https://stellar.expert/explorer/testnet/tx/0212776c44db2a9e35102067e403a02dff43f2242d7fec6100ff8f4c29570af2) |

## Testnet contracts

These match [`deployments.json`](deployments.json). Transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md).

| Contract | Address |
| --- | --- |
| Vault | [`CD57JIFY4PZWBR4JAOM5N2YCLJRX2NSNGYU45MGOI2APFKSAWJZ6EJHR`](https://stellar.expert/explorer/testnet/contract/CD57JIFY4PZWBR4JAOM5N2YCLJRX2NSNGYU45MGOI2APFKSAWJZ6EJHR) |
| Price feed | [`CC44564ZYDPUZS2ZFHKAG3GCE7AM3AU6OJBZVCGSA7QDIT5L4R7BJCLJ`](https://stellar.expert/explorer/testnet/contract/CC44564ZYDPUZS2ZFHKAG3GCE7AM3AU6OJBZVCGSA7QDIT5L4R7BJCLJ) |
| Spot desk | [`CBANZISNFPB6GJYOXWV2ARL2LLHNRIV42NXKVZEEU6JAH6WPFEMQAR3K`](https://stellar.expert/explorer/testnet/contract/CBANZISNFPB6GJYOXWV2ARL2LLHNRIV42NXKVZEEU6JAH6WPFEMQAR3K) |
| Confidential xvUSD | [`CC6Z5QQOGDSRENPDV6STT6ZMU2SMM2EHMGX5KAKHIGPRZQLOQ4U2SRPZ`](https://stellar.expert/explorer/testnet/contract/CC6Z5QQOGDSRENPDV6STT6ZMU2SMM2EHMGX5KAKHIGPRZQLOQ4U2SRPZ) |
| Confidential verifier | [`CDP7CBS26IEXHBLX35VMIQOU4AWEHL5SWWEESGINMY7P3YSZ4INFNP7U`](https://stellar.expert/explorer/testnet/contract/CDP7CBS26IEXHBLX35VMIQOU4AWEHL5SWWEESGINMY7P3YSZ4INFNP7U) |
| Confidential auditor | [`CBYX6ZR4VN2HQNHY32MVZMQFKTQZIWOMAEB7K6JMKZ4J2MW5FV5ZCHDM`](https://stellar.expert/explorer/testnet/contract/CBYX6ZR4VN2HQNHY32MVZMQFKTQZIWOMAEB7K6JMKZ4J2MW5FV5ZCHDM) |
| Admin account (post-quantum) | [`CCWVAVQZYZF4G5AM3FI3SBPNF4GJNH4CTDBMX52H7ETD75YMUJHUJI7D`](https://stellar.expert/explorer/testnet/contract/CCWVAVQZYZF4G5AM3FI3SBPNF4GJNH4CTDBMX52H7ETD75YMUJHUJI7D) |
| Strategist account | [`CDCSRB6FDFWYDKLV7GRQNXDJQPWJDBFHAUWE5CTWEDIMVDP52IZ66B52`](https://stellar.expert/explorer/testnet/contract/CDCSRB6FDFWYDKLV7GRQNXDJQPWJDBFHAUWE5CTWEDIMVDP52IZ66B52) |
| Sentinel account | [`CBEWQEC2VWS25GDE25QQTCL2W3PVDHZFQ7IDYGELJNNRPDSHW4ZZ3P7F`](https://stellar.expert/explorer/testnet/contract/CBEWQEC2VWS25GDE25QQTCL2W3PVDHZFQ7IDYGELJNNRPDSHW4ZZ3P7F) |
| Publisher account | [`CAZI6C5XGG2Z2ASF5KQDKK57W7OEYIQJHAV7MF7JSRCLNM52F4NLBPOM`](https://stellar.expert/explorer/testnet/contract/CAZI6C5XGG2Z2ASF5KQDKK57W7OEYIQJHAV7MF7JSRCLNM52F4NLBPOM) |
| BTC test asset | [`CAY4BZSO5GS4K5MAKRJLSRMYA3N2M7RZ4KEAA5IDYNWJ452UQ2X2YKOM`](https://stellar.expert/explorer/testnet/contract/CAY4BZSO5GS4K5MAKRJLSRMYA3N2M7RZ4KEAA5IDYNWJ452UQ2X2YKOM) |
| ETH test asset | [`CA6ZDWT4HWBLFSZJ3JZ4QPPF7Q5RBPDLIIUM6D5HN7BI7RCOTYBK6KVG`](https://stellar.expert/explorer/testnet/contract/CA6ZDWT4HWBLFSZJ3JZ4QPPF7Q5RBPDLIIUM6D5HN7BI7RCOTYBK6KVG) |
| XLM test asset | [`CBTQPVS5HMYLPS7MNVYFV67WEVIBZ55TIRCB2PO54VWKHH4U4T6QILA2`](https://stellar.expert/explorer/testnet/contract/CBTQPVS5HMYLPS7MNVYFV67WEVIBZ55TIRCB2PO54VWKHH4U4T6QILA2) |
| USDC (Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Noether router | [`CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG`](https://stellar.expert/explorer/testnet/contract/CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG) |
| Noether test USDC | [`CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4`](https://stellar.expert/explorer/testnet/contract/CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4) |
| Passkey WebAuthn verifier | [`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`](https://stellar.expert/explorer/testnet/contract/CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F) |

## The problem

Dollars held as stablecoins mostly sit idle. Meanwhile, traders who want leveraged exposure to crypto assets pay funding to keep those positions open. In principle anyone can collect that payment by holding the asset and shorting the same amount. In practice it means managing two positions, watching margin, rebalancing as prices move and knowing when the trade has stopped paying. Handing that job to a bot or a fund usually means trusting decisions you cannot check.

## The solution

Xavier does the two-sided trade inside a vault. Position sizes come from fixed on-chain rules, a separate Sentinel can veto new risk, and every decision is sealed on chain with a plain-English explanation.

**Who it is for first:** Stellar businesses, such as anchors, payment firms and DAO treasuries, that hold USDC they do not need right away and want to see why every trade happened. It is not for money that must be available at a guaranteed value. We have not yet validated this with any of them.

Testnet only. Funding can turn negative and returns are not guaranteed.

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

## How it works

1. At any time, you deposit USDC and receive xvUSD at the current value per share.
2. The **Strategist** watches funding rates and opens a market when the rules call for it.
3. It asks the vault to sync a market. The contract computes the size from fixed rules; the agent cannot choose it.
4. Opening waits for the **Sentinel**, a separate process with its own key and price source. It can approve, veto or pause. It cannot move funds.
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

Noether's contracts have no call that returns the funding rate. The keeper reads it from the `funding_applied` events in [Noether's public API](https://docs.noether.exchange) and posts it to the vault, which puts money in the best-funded market first. The Sentinel reads the API separately and vetoes a rate that does not match. Both rely on that one API.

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

Limits:

- Neither oracle reports the liquidity behind a price, and the contracts do not check it.
- The spot desk trades at Reflector's last price, so a late update can be traded against.

## Post-quantum signatures

The admin, strategist, Sentinel and funding publisher are each a contract account (`pq-account/`) that accepts an authorization only with **both** an Ed25519 signature and an ML-DSA-65 (FIPS 204) signature, verified on chain by the Protocol 30 host function. Each role has its own ML-DSA seed, derived from `MASTER_SECRET` or, without one, generated at random.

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
| Slippage limit | 0.5% |
| Proposal expires after | 15 minutes |
| Oldest price or funding rate accepted | 30 minutes |
| Smallest deposit | 1 USDC |
| Spot desk fee | 0.05% |
| Cap per market | 40% of the dollars outside the buffer, highest funding first |

A market can take more than its cap when that is what the smallest position needs, or when the remainder is too small to open another.

The vault needs to hold about 44 USDC before anything opens. The app warns before a deposit that would sit idle, and before a withdrawal that would close a whole position.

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
| Gasless deposits | A sponsor account in the API pays fees for wallet creation, vault actions, token sends from smart wallets and private transfer actions |
| USDC | Circle's testnet USDC |
| BTC, ETH, XLM | **Test assets** issued by the deploy script |
| Spot market | **Stand-in**: an oracle-priced desk selling from inventory |
| Perp market | **Noether testnet.** Its USDC is swapped from a project-funded reserve |
| Funding rate | Read from Noether's API, posted by the publisher |
| Asset prices | Reflector, RedStone and Chainlink, read on chain. Any two that are fresh and within 2% give a price |
| Sentinel reference | CoinGecko: bitcoin, ethereum and stellar |
| USDC from other chains | Real Circle CCTP testnet transfers |

## Ask Xavier

The chat is a [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/overview) agent that streams its replies. It reads the vault and balances, and can propose a deposit, withdrawal, send, or any private xvUSD step. It cannot sign or send: the graph pauses, the site shows a confirmation card, and nothing moves until you confirm and sign with your passkey. For a private send you type the recipient and amount into the card, so the model never sees them (anything typed into the chat box does reach it).

It needs `OPENROUTER_API_KEY`; without it the chat only gives fixed answers. Actions need a passkey wallet. Chats are saved in your browser, separately for each wallet, so you can reopen them, start a new one or reply to an earlier answer. When you continue a chat after a server restart, recent messages are sent back so the agent has context.

## Private transfers

> **Versions for confidential transfers.** The source in `confidential/` builds on Soroban SDK 30.0.0 with OpenZeppelin `bb10b0a` (unreleased). The testnet contracts linked in [DEPLOYMENTS.md](DEPLOYMENTS.md) were deployed from the earlier v0.9.0-rc.1 (Soroban SDK 28) source and have not been redeployed. The client library uses JavaScript SDK 14.6.1; the rest of the project uses 17.4.0.

xvUSD can be sent with the amount hidden, through OpenZeppelin's [confidential token](https://docs.openzeppelin.com/stellar-contracts/tokens/confidential/confidential). It has a wrapper contract: you move funds in, send privately with a zero-knowledge proof made in your browser, and the recipient moves them out. The vault and public xvUSD are unchanged.

Turn on **Private** under **Send to another address** in the app. To add the wrapper to an existing deployment, run the **Deploy confidential tokens** workflow, or locally `./scripts/build-confidential.sh && (cd services && npm run deploy:confidential)`, then redeploy the site.

- **Hidden:** private balances and the amounts of private sends. **Public:** both addresses, the timing, and amounts moved in or out.
- The operator's auditor key (derived from `MASTER_SECRET` or `AUDITOR_SEED`) can read every private amount.
- Both sides must turn on the private balance first.
- Keys come from the passkey's WebAuthn PRF output, so the browser and authenticator must support it.
- The balance is rebuilt by the `stellar-confidential-token-sdk` package from contract events that the RPC keeps for about 7 days. A new browser, cleared site data, or a week away while receiving funds can leave the private balance unspendable until an event indexer is added.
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

| Workflow | What it does |
| --- | --- |
| Deploy contracts to testnet | First deployment. It stops if `deployments.json` already exists |
| Deploy confidential tokens to testnet | Adds the private xvUSD wrapper to an existing deployment |
| Redeploy everything to testnet | Replaces the vault and confidential tokens and commits the new IDs |
| Post-quantum testnet check | Tests the hybrid account on testnet |
| Read Noether contract interfaces | Prints Noether's contract functions, read-only |

## Security

Testnet only and not audited. Read [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for roles and risks, and [docs/AUDIT_READINESS.md](docs/AUDIT_READINESS.md) for audit status.

The main open risks:

- The spot desk admin can withdraw the dollars the vault paid for spot, which leaves positions unable to close.
- The publisher key sets funding rates. It cannot set prices.
- While no two of the three oracles are fresh and agree, deposits, early withdrawals and position changes stop. Plain withdrawals still work.
- Neither oracle reports the liquidity behind a price, and the contracts do not check it.
- Every role key derives from `MASTER_SECRET`.

The reserve functions run only on Stellar testnet, and `withdraw_reserve` is refused while a short is open.

## Requirements

- Node 22.12 or later
- Rust through rustup (the toolchain file selects the version and wasm target)
- [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1
- A browser with passkey support

## How to run

With the [requirements](#requirements) installed, deploy your own copy to testnet and start it:

```sh
rm -f deployments.json && ./run.sh
```

Delete `deployments.json` first because it points at the hosted contracts, which only the original secrets control. The first run stops and prints an address to fund with 5 testnet USDC from https://faucet.circle.com (choose Stellar Testnet). Then run `./run.sh` again, without deleting anything.

`./run.sh` builds the contracts, deploys to testnet if `deployments.json` is missing, and starts the web app at http://localhost:8787 with the keeper, Strategist and Sentinel. Deploy writes account secrets to `.env` (never commit it), and contract IDs to `deployments.json` and `DEPLOYMENTS.md`.

Then:

1. **Create passkey wallet** and get Noether's test USDC from https://testnet.noether.exchange/faucet.
2. Fund the reserve on `/app`.
3. **Deposit**. The Strategist then opens a position.

Add `OPENROUTER_API_KEY` to `.env` for model-written explanations and free-form chat.

## Settings

All optional for a local run. See [.env.example](.env.example).

| Variable | Effect |
| --- | --- |
| `MASTER_SECRET` | 32 characters or more. Account keys, post-quantum seeds and the auditor key come from it |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Model-written explanations and free-form chat. Default model `anthropic/claude-haiku-5.5` |
| `COINGECKO_API_KEY` | Higher rate limit for the Sentinel's price check |
| `PINATA_JWT`, `PINATA_GATEWAY` | Pin decision notes to IPFS and read them back |
| `NOETHER_API_URL` | Where funding rates are read |
| `WEB_URL` | Public address of the site, used in links and paid routes |
| `PORT`, `LOOP_SECONDS` | Defaults 8787 and 30 |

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
- Early withdrawal across every open market has not been measured against network transaction limits.
- RedStone and Chainlink write on a price move or a slow heartbeat, so their values may be up to 26 hours old. With Reflector down, the price comes from those two.
- If the Sentinel cannot reach its price source, it vetoes new risk.

## Product gaps

Everything below is still open.

- **The hedge has limits.** A short's gain reaches depositors only up to the project-funded buffer. Gains above it are recorded as owed, and someone who withdraws before they are paid gives up their share.
- **No users or traction yet.** There are no live deposits and no published performance record.
- **No fee in the contracts.** The proposed profit fee is not built. x402 payments go into the vault.
- **Demand is untested.** We have not interviewed target users or run outside testers.
- **Funding rates rest on one source.** They come from Noether's API, not from a contract call.
- **No real hedge value.** Noether runs on testnet with its own test USDC, swapped from a project-funded reserve.
- **Spot is a stand-in.** The spot desk quotes from inventory at an oracle price. It is not a market with depth.
- **Test assets.** BTC, ETH and XLM are issued by the deploy script.
- **No automated Noether test.** The flow has been tested by hand on testnet through the web app. The contract tests use a stand-in.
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
contracts/      common, price-feed, spot-desk, vault
confidential/   confidential token, verifier, auditor
pq-account/     Ed25519 + ML-DSA-65 role account
services/       deploy, keeper, strategist, sentinel, API, sponsor, x402, MCP
web/            homepage, app, docs
scripts/        builds, registry
.github/        deploy and check workflows
```
