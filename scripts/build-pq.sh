#!/usr/bin/env bash
# Builds the post-quantum role account. Needs Stellar CLI 30.0.1.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar contract build --manifest-path pq-account/Cargo.toml
mkdir -p target
npx --yes -p binaryen@134.0.0 wasm-opt -Oz --mvp-features --enable-mutable-globals --enable-sign-ext \
  --strip-debug pq-account/target/wasm32v1-none/release/xavier_pq_account.wasm -o target/pq_account.opt.wasm
echo "pq_account: $(wc -c < target/pq_account.opt.wasm) bytes"
