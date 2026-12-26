#!/usr/bin/env bash
# Builds the confidential token, verifier and auditor contracts. Needs Stellar CLI 30+.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
(cd confidential && stellar contract build)
for name in token verifier auditor; do
  cp "confidential/target/wasm32v1-none/release/xavier_confidential_$name.wasm" "target/confidential_$name.wasm"
  size=$(wc -c < "target/confidential_$name.wasm")
  echo "confidential_$name: $size bytes"
  if [ "$size" -gt 131072 ]; then echo "confidential_$name exceeds the 128 KiB contract limit" >&2; exit 1; fi
done
