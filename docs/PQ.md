# Post-quantum signatures

The admin, strategist, Sentinel and funding publisher are each a contract account that requires both an Ed25519 signature and an ML-DSA-65 (FIPS 204) signature, verified on chain by the Protocol 30 host function. New deployments use `threshold-account/`, which also requires a [threshold signature](#threshold-signatures). Older ones use `pq-account/`, with the two signatures only. Each role has its own ML-DSA seed, derived from `MASTER_SECRET` or, without one, generated at random.

```bash
cargo test --manifest-path pq-account/Cargo.toml
./scripts/build-pq.sh && (cd services && npm run pq:smoke)   # testnet, Friendbot only
```

What this does not cover: transaction envelopes (fee payment) are still Ed25519, as are user passkey wallets and the classic account that issues the test assets. Building needs Stellar CLI 30.0.1.

## Threshold signatures

Required for every new deployment: `npm run deploy` stops without the keys. All four role accounts (`threshold-account/`) need a third signature from a 3-of-5 FROST(Ed25519) key made by distributed key generation. The keys are not derived from `MASTER_SECRET`, so a leaked `MASTER_SECRET` alone cannot act as any role.

| Key | Signs for | Identity is kept |
| --- | --- | --- |
| admin | admin | Offline, in a password manager |
| agents | strategist, Sentinel, publisher | In the server's environment |

1. `age-keygen -o identity-admin.txt` and `age-keygen -o identity-agents.txt`. Keep both out of the repository.
2. Create the keys from the two public recipients: `cd services && AGE_ADMIN_RECIPIENT=age1... AGE_AGENTS_RECIPIENT=age1... npm run frost:keygen`, or set those two repository variables and run **Create the threshold keys**.
3. Commit the four `threshold-*` files.
4. In Render, set `FROST_AGENTS_AGE_IDENTITY` **before** the new deployment goes live. Without it the service stops at startup.
5. Redeploy. The deploy needs `FROST_ADMIN_AGE_IDENTITY` and `FROST_AGENTS_AGE_IDENTITY`. For a GitHub Actions run, add them as secrets and delete them afterwards. Later admin actions need the admin one.

### From the browser only

No age tools are needed. In a password manager, generate two different random passwords of 32 or more characters and save them. Add them as the repository secrets `FROST_ADMIN_AGE_IDENTITY` and `FROST_AGENTS_AGE_IDENTITY`, and set the agents one in Render. Then run **Turn on threshold signatures** or **Redeploy everything to testnet**. Either creates the keys, redeploys every contract and commits the result only if all of it succeeds. Delete the admin secret afterwards.

The encrypted files are committed to the repository, so treat them as public: a short or guessable password would expose the shares.

Limits:

- Each key's five shares are in one file under one identity, and whoever signs holds all of them. Separate signers would be needed for the 3-of-5 to protect anything by itself.
- Someone who gets into the server has `MASTER_SECRET` and the agents identity, so can act as strategist, Sentinel and publisher. They cannot act as admin.
- Losing an identity locks its accounts for good.
- The classic admin key still derives from `MASTER_SECRET`. It issues the test assets, so the third signature does not cover minting them.
