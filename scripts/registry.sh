#!/usr/bin/env bash
# Names the deployed contracts in Stellar Registry (testnet, unverified channel).
#   cargo install --locked stellar-registry-cli --version 0.3.3
#   ./scripts/registry.sh
# Names are shared by everyone, so set REGISTRY_PREFIX if "xavier" is taken.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f deployments.json ] || { echo "deployments.json not found. Run ./run.sh first." >&2; exit 1; }
command -v stellar-registry >/dev/null || { echo "Install the CLI: cargo install --locked stellar-registry-cli --version 0.3.3" >&2; exit 1; }

# The admin key owns the names. It is passed through the environment, not the command line.
STELLAR_ACCOUNT="$(sed -n 's/^ADMIN_SECRET=//p' .env)"
export STELLAR_ACCOUNT
export STELLAR_NETWORK=testnet
prefix="${REGISTRY_PREFIX:-xavier}"

register() {
  local name="unverified/$prefix-$1" id current
  id="$(node -p "require('./deployments.json').$2")"
  current="$(stellar registry fetch-contract-id "$name" 2>/dev/null || true)"
  if [ "$current" = "$id" ]; then
    echo "$name already points to $id"
  elif [ -n "$current" ]; then
    stellar registry update-contract-address --contract-name "$name" --new-address "$id"
  else
    stellar registry register-contract --contract-name "$name" --contract-address "$id"
  fi
}

register vault vault
register price-feed priceFeed
register spot-desk desk
register perp perp

echo "Done. Look one up with: stellar registry fetch-contract-id unverified/$prefix-vault"
