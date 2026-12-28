# Post-quantum signatures

The admin, strategist, Sentinel and funding publisher are each a contract account (`pq-account/`) that accepts an authorization only with **both** an Ed25519 signature and an ML-DSA-65 (FIPS 204) signature, verified on chain by the Protocol 30 host function. Each role has its own ML-DSA seed, derived from `MASTER_SECRET` or, without one, generated at random.

```bash
cargo test --manifest-path pq-account/Cargo.toml
./scripts/build-pq.sh && (cd services && npm run pq:smoke)   # testnet, Friendbot only
```

What this does not cover: transaction envelopes (fee payment) are still Ed25519, as are user passkey wallets and the classic account that issues the test assets. Building needs Stellar CLI 30.0.1.

## Threshold signature on the admin account

Optional, and off until a key is created. The admin account (`threshold-account/`) then needs a third signature: a 3-of-5 FROST(Ed25519) key made by distributed key generation. It is not derived from `MASTER_SECRET`, so a leaked `MASTER_SECRET` alone cannot act as admin. The other three roles are unchanged.

1. `age-keygen -o identity.txt`. Keep the identity in a password manager and nowhere in the repository.
2. Create the key with the public recipient: `cd services && AGE_RECIPIENT=age1... npm run frost:keygen`, or set the `AGE_RECIPIENT` repository variable and run **Create the threshold key**.
3. Commit `threshold.json` and `threshold-shares.age`.
4. Redeploy. The deploy and any later admin action need `FROST_AGE_IDENTITY`. For a GitHub Actions run, add it as a secret and delete the secret afterwards.

The server never signs as admin, so it does not need the identity.

Limits:

- All five shares are in one file under one identity, and whoever signs holds all of them. This protects against a leaked `MASTER_SECRET`, not against someone who gets the identity. Separate signers would be needed for the 3-of-5 to protect anything by itself.
- Losing the identity locks the admin account for good.
- The classic admin key still derives from `MASTER_SECRET`. It issues the test assets, so the third signature does not cover minting them.
