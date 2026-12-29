# Builds the contracts, services and web app; deploys your own copy to testnet on first run.
#   docker compose up --build
FROM node:22-bookworm-slim AS node

FROM rust:1.97.1-bookworm
ARG STELLAR_CLI_VERSION=30.0.1

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN apt-get update \
 && apt-get install -y --no-install-recommends libdbus-1-3 libudev1 \
 && rm -rf /var/lib/apt/lists/*

# The official release binary for this machine (x86_64 or arm64).
RUN curl -sSfL "https://github.com/stellar/stellar-cli/releases/download/v${STELLAR_CLI_VERSION}/stellar-cli-${STELLAR_CLI_VERSION}-$(uname -m)-unknown-linux-gnu.tar.gz" \
  | tar -xz -C /usr/local/bin stellar \
 && stellar --version \
 && rustup target add wasm32v1-none

WORKDIR /app
COPY . .
# Only the optimised wasm in target/ is needed afterwards.
RUN ./scripts/build.sh && rm -rf target/wasm32v1-none target/release pq-account/target threshold-account/target
RUN npm ci --prefix services
RUN npm ci --prefix web && npm run build --prefix web

EXPOSE 8787
ENTRYPOINT ["bash", "/app/docker/entrypoint.sh"]
