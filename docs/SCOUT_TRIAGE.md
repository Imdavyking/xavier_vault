# Scout findings: arithmetic triage

Manual review of the "Integer Overflow Or Underflow" findings (rated Critical) in `docs/scout/`.
This is not an audit. Medium and Enhancement findings are not triaged here.

## Findings

| Report | Flagged | Scanned code |
|---|---|---|
| `vault.md` | 52 | `de048b9` |
| `price-feed.md` | 5 | `de048b9` |
| `spot-desk.md` | 2 | `de048b9` |

## Assessment: no silent wrap-around

The workspace release profile in `Cargo.toml` sets `overflow-checks = true` and `panic = "abort"`.
`scripts/build.sh` builds with `stellar contract build`, which uses that profile.
An overflow or underflow in the flagged `+`, `-` and `sum` expressions therefore traps,
and the whole transaction reverts. No wrapped value is written to storage.

The flagged expressions are:

- **Vault:** balance and share accounting (idle, buffer, owed, supply), before/after token
  balance differences, basis-point sums built from validated rules, sequence counters and timestamps.
- **Spot desk:** `BPS + fee_bps` and `BPS - fee_bps`. A fee above 100% would revert sells.
- **Price feed:** decimal scaling in the scanned version. That code has since changed (see below).

Most multiply-then-divide operations go through `mul_div` in `contracts/common`, which uses
`checked_mul` and `checked_div` and fails with `CommonError::Math`.

## Residual risk

A trap is still a failed call. An expression that could be driven out of range would block the
function that contains it, including a withdrawal. This review found no practical route to that
at realistic token amounts, but it has not been fuzzed or formally verified.

## Open items

- The reports predate later contract changes, notably the three-oracle price feed (`6a8fc34`).
  Re-run the **Scout static analysis** workflow and revisit this file.
- Add fuzz or property tests for share pricing, early withdrawal and settlement.
