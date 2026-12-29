# Working in this repository

- Start the demo: `./run.sh` (needs node, cargo, stellar CLI and testnet access). Deploying your own copy first needs your own threshold keys: see README, How to run.
- Contract tests: `cargo test`. Service tests: `cd services && npm test && npm run typecheck`.
- Web build: `cd web && npm run build`.
- Amounts have 7 decimals, prices 14.
- Invariant: for every market, spot units held equal the size of the Noether short.
- Deposits are open at any time, priced on NAV. Plain withdrawals need no open position; otherwise `withdraw_early`.
- Paid x402 routes: `services/src/x402.ts`. Sample buyer: `cd services && npm run agent` (app running, after a deposit).
- Name deployed contracts: `./scripts/registry.sh`.
- Cross-chain deposits: `services/src/cctp.ts`, `web/src/bridge.ts` (EVM), `web/src/bridge-solana.ts`.
- Never commit `.env`.
