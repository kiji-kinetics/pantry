# syntax=docker/dockerfile:1.7
#
# The container of a server MuJoCo job of the Kitchen simulation (Plan 107,
# Phase 4): the native runner of crates/bakery-native with its model files,
# and the job server that drives it (services/bakery-simulation/server.mjs).
#
# The build context is the repository root. `scripts/run-worker.mjs` stages
# services/bakery-simulation/image/ first (the job server as one module and
# the model files of the runner; the models are not in git).

FROM rust:1.97.0-slim-bookworm AS builder

# bindgen reads the MuJoCo headers with libclang; the scripts run on Node.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends clang libclang-dev nodejs ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src

COPY crates/bakery-native /src/crates/bakery-native
COPY crates/cobot-protocol /src/crates/cobot-protocol
COPY services/bakery-simulation/image/assets /src/assets
COPY scripts/bakery-robots/install-native-sdk.mjs \
     scripts/bakery-robots/package-native.mjs \
     scripts/bakery-robots/native-package-files.mjs \
     scripts/bakery-robots/build-paths.mjs \
     scripts/bakery-robots/THIRD_PARTY_NOTICES \
     /src/scripts/bakery-robots/

RUN node scripts/bakery-robots/install-native-sdk.mjs /opt/mujoco
ENV MUJOCO_DIR=/opt/mujoco
RUN node scripts/bakery-robots/package-native.mjs /opt/bakery-native

FROM node:22-bookworm-slim

COPY --from=builder /opt/bakery-native /opt/bakery-native
COPY services/bakery-simulation/image/server.mjs /opt/bakery-simulation/server.mjs

USER 65532:65532

ENV PORT=8080 \
    BAKERY_NATIVE_BINARY=/opt/bakery-native/bin/bakery-native \
    BAKERY_NATIVE_ROOT=/opt/bakery-native \
    BAKERY_SIMULATION_WORK=/tmp

EXPOSE 8080

ENTRYPOINT ["node", "/opt/bakery-simulation/server.mjs"]
