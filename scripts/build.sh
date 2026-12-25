#!/usr/bin/env bash
# Builds and size-optimises the contracts. Needs Stellar CLI 25.2+.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar contract build
./scripts/build-pq.sh
OUT=target/wasm32v1-none/release
for name in price_feed spot_desk perp vault; do
  npx --yes -p binaryen@134.0.0 wasm-opt -Oz --mvp-features --enable-mutable-globals --enable-sign-ext \
    --strip-debug "$OUT/xavier_$name.wasm" -o "target/$name.opt.wasm"
  size=$(wc -c < "target/$name.opt.wasm")
  echo "$name: $size bytes"
  if [ "$size" -gt 131072 ]; then echo "$name exceeds the 128 KiB contract limit" >&2; exit 1; fi
done
