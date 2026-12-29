# Deploy from a browser

You need a GitHub account and a Render account. Keep this repository free of any `.env` file.

1. **Put the code on GitHub** in a public repository, including the `.github` folder.
2. Delete `deployments.json` and the four `threshold-*.json` and `threshold-*.age` files. They belong to the hosted deployment.
3. **Make three secrets:** three different random strings of at least 32 characters, for example from a password manager. Save them. Never commit them.
4. In GitHub, open **Settings → Secrets and variables → Actions** and add them as `MASTER_SECRET`, `FROST_ADMIN_AGE_IDENTITY` and `FROST_AGENTS_AGE_IDENTITY`.
5. Open **Actions → Redeploy everything to testnet → Run workflow**. The first run stops and prints an address that needs test USDC.
6. Send it at least 5 USDC from <https://faucet.circle.com> (network: Stellar Testnet), then run the workflow again. It creates the threshold keys and commits them with the contract IDs and transaction hashes.
7. In Render, choose **New → Blueprint** and pick the repository. Enter the same `MASTER_SECRET` and `FROST_AGENTS_AGE_IDENTITY`, and your `OPENROUTER_API_KEY` if you have one. Then delete the `FROST_ADMIN_AGE_IDENTITY` secret from GitHub and keep it in your password manager.
8. When Render shows the site address, set `WEB_URL` to it.

Then fund the Noether USDC reserve on `/app`, from <https://testnet.noether.exchange/faucet>.

On Render's free plan the service sleeps when nobody is visiting, and the agents stop until it wakes. Decision explanations saved on its disk are lost on restart; the hashes stay on chain.

## Settings

| Variable | Where | Effect |
| --- | --- | --- |
| `NOETHER_API_URL` | services | Overrides where funding rates are read |

Each position needs at least 10 Noether USDC of margin. A position needs about 44 USDC deposited. To close one by hand: `cd services && npx tsx src/noether.ts close BTC`.
