# Deploy from a browser

You need a GitHub account and a Render account. Keep this repository free of any `.env` file.

1. **Put the code on GitHub** in a public repository, including the `.github` folder.
2. **Make a master secret:** a random string of at least 32 characters, for example from a password manager. Save it. Never commit it.
3. In GitHub, open **Settings → Secrets and variables → Actions** and add `MASTER_SECRET`.
4. Open **Actions → Deploy contracts to testnet → Run workflow**. The first run stops and prints an address that needs test USDC.
5. Send it USDC from <https://faucet.circle.com> (network: Stellar Testnet). At least 16 is needed.
6. Run the workflow again. It commits `deployments.json` and `DEPLOYMENTS.md`, which list the contract IDs and transaction hashes.
7. In Render, choose **New → Blueprint** and pick the repository. Enter the same `MASTER_SECRET`, and your `OPENROUTER_API_KEY` if you have one.
8. When Render shows the site address, set `WEB_URL` to it.

On Render's free plan the service sleeps when nobody is visiting, and the agents stop until it wakes. Decision explanations saved on its disk are lost on restart; the hashes stay on chain.

## Testnet extras: Noether and rounds

Both are off unless you set them, and both need a fresh deployment.

| Variable | Where | Effect |
| --- | --- | --- |
| `ROUND_SECONDS` | deploy and services | Locks withdrawals until the round closes, then allows one day before the next round |
| `NOETHER_SYMBOL` | services | Runs that market's short on Noether, for example `BTC` |

Noether needs at least 10 of its USDC in the reserve (fund it on `/app`) and about 43 Circle USDC deposited, with that market at 100% weight. To close the short by hand: `cd services && npx tsx src/noether.ts close`.
