# SCF Audit Bank readiness

Checklist: https://stellar.gitbook.io/scf-handbook/supporting-programs/audit-bank/audit-readiness-checklist

| Item | Status |
| --- | --- |
| Funded through the Stellar Community Fund | Not confirmed. Required to apply. |
| Repository hygiene | Good: contracts, services and web are separated and documented. |
| Integration tests | **Partial.** Contract tests use a mock Noether. There is no end-to-end testnet test. |
| Threat model | Draft in [THREAT_MODEL.md](THREAT_MODEL.md). The team should review it. |
| Data flow diagram | In the threat model, with trust boundaries. |
| Tooling scan (optional) | Clippy run. Scout pending. |

## Clippy (run on the vault, price feed and spot desk)

No errors. Six warnings, all in the vault, none a security problem:

| Warning | Count | Why it is left |
| --- | --- | --- |
| Borrowed expression already implements the trait | 3 | Style only. |
| Too many arguments (`open_pair`, 8 of 7) | 1 | Readability only. |
| Trait `Router` / `Market` never used | 2 | They exist to generate the Noether contract clients. |

## Running Scout

Not run yet. Copy [scout-workflow.yml](scout-workflow.yml) to `.github/workflows/scout.yml` on `main`
(GitHub web editor), then run **Scout static analysis** from the Actions tab. The reports are committed to
`docs/scout/`.
