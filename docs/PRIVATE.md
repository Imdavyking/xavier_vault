# Private transfers

> **Built for Stellar Protocol 30.** The confidential contracts use Soroban SDK 30.0.0 with OpenZeppelin `bb10b0a` (unreleased) and are deployed on testnet (see [DEPLOYMENTS.md](../DEPLOYMENTS.md)).

xvUSD can be sent with the amount hidden, through OpenZeppelin's [confidential token](https://docs.openzeppelin.com/stellar-contracts/tokens/confidential/confidential). It has a wrapper contract: you move funds in, send privately with a zero-knowledge proof made in your browser, and the recipient moves them out. The vault and public xvUSD are unchanged.

Turn on **Private** under **Send to another address** in the app. To add the wrapper to an existing deployment, run the **Deploy confidential tokens** workflow, or locally `./scripts/build-confidential.sh && (cd services && npm run deploy:confidential)`, then redeploy the site.

- **Hidden:** private balances and the amounts of private sends. **Public:** both addresses, the timing, and amounts moved in or out.
- The operator's auditor key (derived from `MASTER_SECRET` or `AUDITOR_SEED`) can read every private amount.
- Both sides must turn on the private balance first.
- Keys come from the passkey's WebAuthn PRF output, so the browser and authenticator must support it.
- The balance is rebuilt by the `stellar-confidential-token-sdk` package from contract events that the RPC keeps for about 7 days. A new browser, cleared site data, or a week away while receiving funds can leave the private balance unspendable until an event indexer is added.
- Testnet only. The proofs are not fully zero-knowledge yet.
