# Xavier

A delta-neutral funding vault on Stellar. Deposit USDC and receive xvUSD. The vault holds tokenized gold and equities, shorts the same amount on a perpetual market, and keeps the funding that leveraged longs pay.

## Testnet contracts

Transaction hashes are in [DEPLOYMENTS.md](DEPLOYMENTS.md).

| Contract | Address |
| --- | --- |
| Vault and xvUSD token | [`CBOJD2UDBA434A3V3SSD7BXFOKV6PRIW6HP27GXCR37KLLBVF2HZXWPW`](https://stellar.expert/explorer/testnet/contract/CBOJD2UDBA434A3V3SSD7BXFOKV6PRIW6HP27GXCR37KLLBVF2HZXWPW) |
| Price feed | [`CAZBT7QMKXSVSTEE7R7JJYPDWZRWAM4YT5ANWYXI3K7RSALVRTMO35TM`](https://stellar.expert/explorer/testnet/contract/CAZBT7QMKXSVSTEE7R7JJYPDWZRWAM4YT5ANWYXI3K7RSALVRTMO35TM) |
| Spot desk | [`CALDEUYP5YWCLQ6BFJG3HQJMZRSQRJP4GPKZQ6KCGWWHLOLE35A6CXIH`](https://stellar.expert/explorer/testnet/contract/CALDEUYP5YWCLQ6BFJG3HQJMZRSQRJP4GPKZQ6KCGWWHLOLE35A6CXIH) |
| Perp | [`CA7OYORZHYTNJLGH2KCHQQBGQJGZYESAQEVIA7EUKZEYY7RWW6FTMRX4`](https://stellar.expert/explorer/testnet/contract/CA7OYORZHYTNJLGH2KCHQQBGQJGZYESAQEVIA7EUKZEYY7RWW6FTMRX4) |
| Confidential xvUSD | [`CD4DYMXNHZIBQ34IH6WTQGTE6AUV5VFPG3QHUBU44PZWA5DYFOUC57XD`](https://stellar.expert/explorer/testnet/contract/CD4DYMXNHZIBQ34IH6WTQGTE6AUV5VFPG3QHUBU44PZWA5DYFOUC57XD) |
| Confidential verifier | [`CC5IYEOILIG6NDKXOGZAOHEPEZ3KGL57G2WEE4DRDPZULB3T37SM4FP4`](https://stellar.expert/explorer/testnet/contract/CC5IYEOILIG6NDKXOGZAOHEPEZ3KGL57G2WEE4DRDPZULB3T37SM4FP4) |
| Confidential auditor | [`CDCILDBHFO3ZJMSW3DOHC7ER7JQJ5ZGJSV5XGB6MPEDEO5GN6U5NENBC`](https://stellar.expert/explorer/testnet/contract/CDCILDBHFO3ZJMSW3DOHC7ER7JQJ5ZGJSV5XGB6MPEDEO5GN6U5NENBC) |
| Admin account (post-quantum) | [`CDOSWDOXO6ZLS5O2IEPERIQIQGRFTZ5445ZRNZRLNK7S52OSWRZTYUPW`](https://stellar.expert/explorer/testnet/contract/CDOSWDOXO6ZLS5O2IEPERIQIQGRFTZ5445ZRNZRLNK7S52OSWRZTYUPW) |
| Strategist account | [`CBUFK5JAHFTSTPKI7NQ4TNQEY7N2MQTWPVCK3KNDI4NQB7LG4V7YHUV4`](https://stellar.expert/explorer/testnet/contract/CBUFK5JAHFTSTPKI7NQ4TNQEY7N2MQTWPVCK3KNDI4NQB7LG4V7YHUV4) |
| Sentinel account | [`CA2GBURRPAXP5SWETXTWXIGQ3J7ICHU7R375ISQLI7KCW3UOUFLROHCM`](https://stellar.expert/explorer/testnet/contract/CA2GBURRPAXP5SWETXTWXIGQ3J7ICHU7R375ISQLI7KCW3UOUFLROHCM) |
| Publisher account | [`CBRTIH7M76QN4WFFZOMRC5U442NYD5WRK6OS4YBDOUBRY7Q7DGU4HIMJ`](https://stellar.expert/explorer/testnet/contract/CBRTIH7M76QN4WFFZOMRC5U442NYD5WRK6OS4YBDOUBRY7Q7DGU4HIMJ) |
| XAU test asset | [`CBBWINUJPUSD45SACP2RKISKCA53H3PEABBBDOT664JWTI76K4K3QJKE`](https://stellar.expert/explorer/testnet/contract/CBBWINUJPUSD45SACP2RKISKCA53H3PEABBBDOT664JWTI76K4K3QJKE) |
| SPY test asset | [`CAX64HPBAA2HH2LIVJPQCPR45O3MCR2P22PG2RLJQID7SGECMV33V55X`](https://stellar.expert/explorer/testnet/contract/CAX64HPBAA2HH2LIVJPQCPR45O3MCR2P22PG2RLJQID7SGECMV33V55X) |
| AAPL test asset | [`CBLX2XHLNDP74I4CPMLW7KXHLYBTWKI4TBG5VXECSOKNLWEELRDW6ZV2`](https://stellar.expert/explorer/testnet/contract/CBLX2XHLNDP74I4CPMLW7KXHLYBTWKI4TBG5VXECSOKNLWEELRDW6ZV2) |
| USDC (Circle testnet) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |

## The problem

Dollars held as stablecoins mostly sit idle. Meanwhile, traders who want leveraged exposure to assets like gold and equities pay funding to keep those positions open. In principle anyone can collect that payment by holding the asset and shorting the same amount. In practice it means managing two positions, watching margin, rebalancing as prices move and knowing when the trade has stopped paying. Handing that job to a bot or a fund usually means trusting decisions you cannot check.

## The solution

Xavier does the two-sided trade inside a vault. Position sizes come from fixed on-chain rules, a separate Sentinel can veto new risk, and every decision is sealed on chain with a plain-English explanation.

**Who it is for:** people who want a dollar position that earns from leverage demand without betting on the price of the asset, and who want to see why every trade happened.

Testnet only. Unaudited. Funding can turn negative and returns are not guaranteed.

## How it works

1. You deposit USDC and receive xvUSD at the current value per share.
2. The **Strategist** asks the vault to sync a market. The contract computes the size from fixed rules; the agent cannot choose it.
3. Any trade that adds risk waits for the **Sentinel**, a separate process with its own key and price source. It can approve, veto or pause. It cannot move funds.
4. Execution buys the asset and opens a short of exactly the same size.
5. Every proposal, approval, veto and execution is sealed into an on-chain hash chain. The explanation text is stored off chain and its sha256 is sealed, so edits are detectable.
6. Withdrawing unwinds your share of every position in one transaction.

Trades that reduce risk need no approval. Anyone can call `protect` to top up or shrink a short whose margin has thinned.

## Post-quantum signatures

The admin, strategist, Sentinel and price publisher are each a contract account (`pq-account/`) that accepts an authorization only with **both** an Ed25519 signature and an ML-DSA-65 (FIPS 204) signature, verified on chain by the Protocol 30 host function. Each role has its own ML-DSA seed, derived from `MASTER_SECRET` or, without one, generated at random.

```bash
cargo test --manifest-path pq-account/Cargo.toml
./scripts/build-pq.sh && (cd services && npm run pq:smoke)   # testnet, Friendbot only
```

What this does not cover: transaction envelopes (fee payment) are still Ed25519, as are user passkey wallets and the classic account that issues the test assets. Building needs Stellar CLI 30.0.1. The ML-DSA code is unaudited, like the rest of the project.

## Sizing rules

| Rule | Value |
| --- | --- |
| Dollar buffer | 5% |
| Short margin | 33.33% (about 3x) |
| Protect below | 15% margin |
| Open or add when funding is at least | 5% a year |
| Close when funding is below | 0% |
| Smallest trade | 1% of the vault |
| Price move allowed before execution | 1% |
| Weights | Gold 40%, S&P 500 30%, Apple 30% |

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
| XAU, SPY, AAPL | **Test assets** issued by the deploy script |
| Spot market | **Stand-in**: an oracle-priced desk selling from inventory |
| Perp market | **Own testnet market.** Stellar has no gold or equity perps to hedge on today. The vault reaches it through a small interface, so another venue can be added with an adapter |
| Leveraged longs | **Seeded** by the deploy script so funding starts positive |
| Gold price | Read on chain from Reflector's testnet fiat oracle, fixed at deployment |
| Stock prices | Published by this project from public quotes. `PRICE_MODE=sim` simulates them |
| Sentinel reference | CoinGecko: Tether Gold (XAUT) and the Ondo tokenized SPY and Apple tokens |
| USDC from other chains | Real Circle CCTP testnet transfers |

## Ask Xavier

The chat is a [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/overview) agent that streams its replies. It reads the vault and balances, and can propose a deposit, withdrawal, send, or any private xvUSD step. It cannot sign or send: the graph pauses, the site shows a confirmation card, and nothing moves until you confirm and sign with your passkey. For a private send you type the recipient and amount into the card, so the model never sees them (anything typed into the chat box does reach it).

It needs `OPENROUTER_API_KEY`; without it the chat only gives fixed answers. Actions need a passkey wallet. Conversations are held in memory and cleared on restart.

## Private transfers

xvUSD can be sent with the amount hidden, through OpenZeppelin's [confidential token](https://docs.openzeppelin.com/stellar-contracts/tokens/confidential/confidential). It has a wrapper contract: you move funds in, send privately with a zero-knowledge proof made in your browser, and the recipient moves them out. The vault and public xvUSD are unchanged.

Turn on **Private** under **Send to another address** in the app. To add the wrapper to an existing deployment, run the **Deploy confidential tokens** workflow, or locally `./scripts/build-confidential.sh && (cd services && npm run deploy:confidential)`, then redeploy the site.

- **Hidden:** private balances and the amounts of private sends. **Public:** both addresses, the timing, and amounts moved in or out.
- The operator's auditor key (derived from `MASTER_SECRET` or `AUDITOR_SEED`) can read every private amount.
- Both sides must turn on the private balance first.
- Keys come from the passkey's WebAuthn PRF output, so the browser and authenticator must support it.
- The balance is rebuilt from network events, which the RPC keeps for about 7 days. A new browser, cleared site data, or a week away while receiving funds can leave the private balance unspendable until an event indexer is added.
- Testnet only. OpenZeppelin's contracts and circuits are audited; the SDK is not, and the proofs are not fully zero-knowledge yet.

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

Real testnet USDC cannot be minted, so the first run stops and prints an address to fund with 14 USDC from https://faucet.circle.com (Stellar Testnet). Run it again afterwards. The markets are seeded small to match: keep total deposits under about 20 USDC so funding stays positive.

```sh
./run.sh
```

This builds the contracts, deploys to testnet on the first run, and starts the web app at http://localhost:8787 with the keeper, Strategist and Sentinel. Deploy writes account secrets to `.env` (never commit it), and contract IDs to `deployments.json` and `DEPLOYMENTS.md`.

Then: **Create passkey wallet**, **Bring USDC from another chain**, **Deposit**. Within a few loops the agents hedge the deposit.

Optional settings are listed in `.env.example`. Add `OPENROUTER_API_KEY` to `.env` for model-written explanations and free-form chat.

### See the guard rails

```sh
cd services
npm run scenario -- bears   # shorts crowd in, funding turns negative, the vault unwinds
npm run scenario -- calm    # closes those shorts
npm run scenario -- spike   # the S&P 500 jumps 20% and the short gets protected
```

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

They are registered as `unverified/xavier-vault`, `-price-feed`, `-spot-desk` and `-perp`. Set `REGISTRY_PREFIX` if a name is taken.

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
./scripts/build.sh && cargo test -p xavier-vault --features wasm-tests --test wasm
cd services && npm test && npm run typecheck
```

The wasm test deploys the built contracts and runs a three-market cycle. The interface test checks that every call the services encode matches the compiled contracts.

## Trust and limitations

- The admin key can change the rules, add markets and unpause. It should be a multisig before real funds.
- Stock prices have one publisher. A production deployment needs a decentralised oracle for them.
- If the gold oracle goes more than 30 minutes without an update, calls that price the vault fail until it resumes, withdrawals included.
- The perp pool is the counterparty. If it runs short, closes fail.
- Deposits are priced at current value. The cost of hedging new money is shared by all holders.
- Deposits sit as dollars until the agents hedge them.
- When an exchange is closed, the last quote is re-published and counts as fresh.
- In live mode, if the Sentinel cannot reach its price source, it vetoes new risk.

## Layout

```
contracts/   common, price-feed, spot-desk, perp, vault
services/    deploy, keeper, strategist, sentinel, API, sponsor, x402, MCP
web/         passkey wallet, vault view, chat, decision ledger
scripts/     build, registry
```
