# Xavier threat model

Scope: the testnet deployment. Written from the vault, price feed, spot desk, post-quantum account
contracts and role key handling. The confidential token contracts and web app were not reviewed.

## Data flow

```mermaid
flowchart LR
  subgraph user [User browser]
    U[Passkey wallet]
  end
  subgraph server [Server, holds MASTER_SECRET]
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
  EXT[CoinGecko, Noether API]
  U -->|signed actions| API --> V
  ST -->|propose, execute, close| V
  SE -->|sign off, veto, pause| V
  PB -->|prices| F
  PB -->|funding rates| V
  EXT --> PB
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
| Publisher | Feed `set_price`, vault `set_funding` | **Critical.** Sets any price. Anyone can trade with the desk, so the thief can buy low, sell high and empty it. Skews NAV, so deposits and exits are mispriced. Fake rates force opens or closes. | Sentinel compares price and rate only when a position is opened. |
| Strategist | `propose`, `execute`, `close` | Churns positions so depositors pay fees. Cannot open without the Sentinel. | Sizes are fixed by rules. |
| Sentinel | `sign_off`, `veto`, `pause`, `close` | Approves bad entries, blocks all entries, pauses, or churns by closing. Cannot move funds. | Only admin unpauses. |
| Sponsor, facilitator | Pay fees, settle x402 | Loses their XLM and can halt gasless actions. | |
| Auditor | Decrypts private amounts | Every private amount is exposed. | |

**All role keys, both signature halves and the auditor key derive from `MASTER_SECRET`.** Leaking that one
value is every row above at once, and the post-quantum pair adds no protection against it. Anyone who can
change a GitHub workflow can read the repository secret.

## STRIDE

| Threat | Example | Status |
| --- | --- | --- |
| Spoofing | Stolen role key or `MASTER_SECRET` | Open: split keys, admin multisig |
| Tampering | Publisher posts a false price | Open: independent oracle, per-update price bound |
| Repudiation | A decision is denied later | Mitigated: hash chain of records |
| Information disclosure | Auditor key reads private sends | Accepted on testnet, documented |
| Denial of service | Stale feed blocks deposits and early exits while positions are open; empty reserve blocks opening; drained desk blocks closing | Partly tested |
| Elevation of privilege | Admin changes rules with no delay | Open: timelock |

## Known risks in the contracts

1. The spot desk holds depositor value and its admin can withdraw it.
2. The desk trades with anyone at the published price, so a late price update can be traded against.
3. `check_rules` sets no upper bound on `max_price_age` or `proposal_ttl`.
4. One publisher controls both prices and funding rates.
