#!/usr/bin/env bash
# First run: makes passwords and threshold keys, deploys to testnet, then starts the app.
# Keys and contract IDs are kept in the state volume, so later runs reuse them.
set -euo pipefail
umask 077

APP="${APP_DIR:-/app}"
STATE="${STATE_DIR:-/state}"
FILES=(.env deployments.json DEPLOYMENTS.md
  threshold-admin.json threshold-admin-shares.age
  threshold-agents.json threshold-agents-shares.age)

cd "$APP"

if [ "${1:-}" = "test" ]; then
  # One small shared build folder, so the three Rust projects fit on a modest disk.
  export CARGO_TARGET_DIR=/tmp/test-target CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_INCREMENTAL=0
  cargo test --locked
  cargo test --locked --manifest-path pq-account/Cargo.toml
  cargo test --locked --manifest-path threshold-account/Cargo.toml
  cd services
  npm test
  exec npm run typecheck
fi

mkdir -p "$STATE"
for f in "${FILES[@]}"; do
  if [ -f "$STATE/$f" ]; then cp "$STATE/$f" "$f"; fi
done

save() {
  for f in "${FILES[@]}"; do
    if [ -f "$f" ]; then cp "$f" "$STATE/$f"; fi
  done
}
# Saved even when a step stops early, such as the deploy asking for test USDC.
trap save EXIT

touch .env
for name in FROST_ADMIN_AGE_IDENTITY FROST_AGENTS_AGE_IDENTITY; do
  if [ -z "${!name:-}" ] && ! grep -q "^$name=" .env; then
    echo "$name=$(openssl rand -hex 32)" >> .env
  fi
done

if [ ! -f threshold-admin.json ]; then
  (cd services && npm run frost:keygen)
  save
fi

if [ ! -f deployments.json ]; then
  if ! (cd services && npm run deploy); then
    echo
    echo "Deploy stopped. If it asked for test USDC, send it, then run: docker compose up"
    exit 1
  fi
  save
fi

trap - EXIT
cd services
exec node --import tsx src/start.ts
