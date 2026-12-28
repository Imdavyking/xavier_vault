#!/usr/bin/env bash
# Builds the post-quantum role account. Needs Stellar CLI 30.0.1.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
for name in pq_account threshold_account; do
  dir=${name//_/-}
  stellar contract build --manifest-path "$dir/Cargo.toml"
  npx --yes -p binaryen@134.0.0 wasm-opt -Oz --mvp-features --enable-mutable-globals --enable-sign-ext \
    --strip-debug "$dir/target/wasm32v1-none/release/xavier_${name}.wasm" -o "target/${name}.opt.wasm"
  echo "${name}: $(wc -c < "target/${name}.opt.wasm") bytes"
done
