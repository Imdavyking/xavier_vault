# SCF Audit Bank readiness

Checklist: https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank/audit-readiness-checklist

| Item | Status |
| --- | --- |
| Funded through the Stellar Community Fund | Not confirmed. Required to apply. |
| Repository hygiene | Good: contracts, services and web are separated and documented. |
| Integration tests | **Partial.** Contract tests use a mock Noether. There is no end-to-end testnet test. |
| Threat model | Draft in [THREAT_MODEL.md](THREAT_MODEL.md). The team should review it. |
| Data flow diagram | In the threat model, with trust boundaries. |
| Tooling scan (optional) | Clippy and Scout run. Scout findings are triaged below; none fixed. |

## Clippy (run on the vault, price feed and spot desk)

No errors. Six warnings, all in the vault, none a security problem:

| Warning | Count | Why it is left |
| --- | --- | --- |
| Borrowed expression already implements the trait | 3 | Style only. |
| Too many arguments (`open_pair`, 8 of 7) | 1 | Readability only. |
| Trait `Router` / `Market` never used | 2 | They exist to generate the Noether contract clients. |

## Scout (run 28 December 2026 on the vault, price feed and spot desk)

Reports are in [`docs/scout/`](scout/). Their line numbers for the vault refer to commit `71288fc`, when it was a single `lib.rs`.

| Crate | Critical | Medium | Minor | Enhancement |
| --- | --- | --- | --- | --- |
| Vault | 52 | 9 | 0 | 17 |
| Price feed | 5 | 1 | 0 | 2 |
| Spot desk | 2 | 3 | 0 | 2 |

### Critical: integer overflow or underflow (59)

All the Critical findings are this one detector. The release profile in the root [`Cargo.toml`](../Cargo.toml) sets `overflow-checks = true`, so an overflow or underflow panics and the transaction reverts. It cannot wrap into a wrong balance. `mul_div` also multiplies and divides with `checked_mul` and `checked_div`.

What remains is availability: a call whose arithmetic overflows fails. The code is unchanged.

### Medium and Enhancement

The 13 Medium findings were reviewed by type against the current code (29 December 2026). This was a code read, not an audit. None was found exploitable as deployed.

| Finding type | Assessment |
| --- | --- |
| Unsafe unwrap | The unwrapped settings are written in the constructor. |
| Unsafe map access | Missing entries are handled. |
| Storage growth, unexpected revert | Markets are capped at 4, and each record has its own key. |
| `Vec` input | It affects only the caller's transaction, and `withdraw_early` checks every price against the oracle. |
| Front running | User deposits and withdrawals carry minimum amounts, and desk trades take limit arguments. |

The front running assessment depends on the oracle-priced desk and does not carry over to a DEX. Separately from Scout, `close` and closing through `execute` should check the signed price against the oracle before mainnet.

The Enhancement findings have not been reviewed one by one.

To run it again, use the **Scout static analysis** workflow in the Actions tab.
