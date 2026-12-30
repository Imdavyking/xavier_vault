# Xavier threat model

Scope: the testnet deployment. Written from the vault, price feed, spot desk, role account
contracts and role key handling. The confidential token contracts and web app were not reviewed.

## Data flow

```mermaid
flowchart LR
  subgraph user [User browser]
    U[Passkey wallet]
  end
  subgraph server [Server, holds MASTER_SECRET and the agents key]
    API[API and sponsor]
    ST[Strategist]
    SE[Sentinel]
    PB[Publisher / keeper]
  end
  subgraph chain [Stellar testnet]
    V[Vault]
    D[Spot desk]
    F[Price feed]
    N[Noether]
  end
  EXT[CoinGecko]
  U -->|signed actions| API --> V
  ST -->|propose, execute, close| V
  SE -->|sign off, veto, pause| V
  RF[Reflector] --> F
  RS[RedStone] --> F
  CL[Chainlink] --> F
  PB -->|funding rates| V
  N -->|funding events, via RPC| PB
  N -->|funding events, via RPC| SE
  EXT --> SE
  V <--> D
  V <--> N
  F --> V
  F --> D
```

Trust boundaries: browser to server, server to chain, external APIs to server, GitHub to server secrets.

## Roles, and what a stolen key can do

| Role | Allowed | If stolen | Current limit |
| --- | --- | --- | --- |
| Admin | `set_rules`, `add_market`, `unpause`, `pause`, `close`, `withdraw_buffer`, `withdraw_reserve`; desk `list` and `withdraw` | **Critical.** Withdraws the desk's dollars, which includes what the vault paid for spot, so positions cannot be unwound. Relists a market to another token. Sets a huge `max_price_age`. | Vault buffer and reserve cannot leave while a short is open. Nothing limits the desk. |
| Publisher | Vault `set_funding` | **High.** Fake rates force opens or closes. It cannot set prices. | An open needs the Sentinel, which compares the rate with Noether's. |
| Strategist | `propose`, `execute`, `close` | Churns positions so depositors pay fees. Cannot open without the Sentinel. | Sizes are fixed by rules. |
| Sentinel | `sign_off`, `veto`, `pause`, `close` | Approves bad entries, blocks all entries, pauses, or churns by closing. Cannot move funds. | Only admin unpauses. |
| Sponsor, facilitator | Pay fees, settle x402 | Loses their XLM and can halt gasless actions. | |
| Auditor | Decrypts private amounts | Every private amount is exposed. | |

Each role needs three signatures: Ed25519 and ML-DSA-65, which derive from `MASTER_SECRET`, and a
[threshold signature](PQ.md#threshold-signatures), which does not. So what a leak gives depends on what leaked:

| Leaked | What it gives |
| --- | --- |
| `MASTER_SECRET` alone | No role. It does give the classic accounts (the sponsor, and the issuer of the test assets, which can mint and sell them to the desk) and the auditor key, unless `AUDITOR_SEED` is set. |
| `MASTER_SECRET` and the agents identity, both held by the server | Also the Strategist, Sentinel and Publisher rows. |
| `MASTER_SECRET` and the admin identity | Also the Admin row. |

Each threshold key's five shares sit in one encrypted file, so one identity holds the whole key. Anyone who
can change a GitHub workflow can read the repository secrets, including the admin identity while it is there.

## Testnet setup and mainnet plan

These risks come from the testnet setup. The mainnet column is a plan and is not built yet.

| On testnet today | Risk | Plan for mainnet |
| --- | --- | --- |
| An oracle-priced spot desk stands in for a DEX | Its admin can withdraw what it holds, and a late price update can be traded against | Replace the desk with a Stellar DEX such as Soroswap or Aquarius, with price limits checked against the oracle |
| Noether uses its own test USDC, swapped from a project-funded reserve | A short's gain is paid only up to the buffer, and the rest is recorded as owed | Confirm Noether takes Circle USDC on mainnet, then remove the reserve swap |
| BTC, ETH and XLM are test assets issued by the deploy script | The issuer key can mint them and sell them to the desk | Use real tokens |
| Role key shares sit in one encrypted file per key, with passwords held by the server and GitHub | Whoever holds a password holds that key | Split shares across separate servers and providers, and keep the secrets off GitHub |

## STRIDE

| Threat | Example | Status |
| --- | --- | --- |
| Spoofing | Stolen role key or `MASTER_SECRET` | Partly: roles need a threshold signature. Open: shares on separate servers |
| Tampering | One oracle reports a false price | Mitigated: a price needs two of Reflector, RedStone and Chainlink within 2%, so one false report is outvoted. Liquidity is not checked |
| Repudiation | A decision is denied later | Mitigated: hash chain of records |
| Information disclosure | Auditor key reads private sends | Accepted on testnet, documented |
| Denial of service | A stale oracle, or two that disagree, blocks deposits, early exits and position changes; empty reserve blocks opening; drained desk blocks closing | Partly tested |
| Elevation of privilege | Admin changes rules with no delay | Open: timelock |

## Known risks in the contracts

1. The spot desk holds depositor value and its admin can withdraw it.
2. The desk trades with anyone at Reflector's last price, so a late update can be traded against.
3. `check_rules` sets no upper bound on `max_price_age` or `proposal_ttl`.
4. Funding rates rest on one source, Noether's events, read through one RPC server.
