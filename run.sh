#!/usr/bin/env bash
# One command: build, deploy to testnet on first run, then start everything.
set -euo pipefail
cd "$(dirname "$0")"
for tool in node npm cargo stellar; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. See README, Requirements." >&2; exit 1; }
done
./scripts/build.sh
(cd services && npm ci)
(cd web && npm ci && npm run build)
[ -f deployments.json ] || (cd services && npm run deploy)
cd services && npm start
