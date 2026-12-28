# Post-quantum signatures

The admin, strategist, Sentinel and funding publisher are each a contract account (`pq-account/`) that accepts an authorization only with **both** an Ed25519 signature and an ML-DSA-65 (FIPS 204) signature, verified on chain by the Protocol 30 host function. Each role has its own ML-DSA seed, derived from `MASTER_SECRET` or, without one, generated at random.

```bash
cargo test --manifest-path pq-account/Cargo.toml
./scripts/build-pq.sh && (cd services && npm run pq:smoke)   # testnet, Friendbot only
```

What this does not cover: transaction envelopes (fee payment) are still Ed25519, as are user passkey wallets and the classic account that issues the test assets. Building needs Stellar CLI 30.0.1.
