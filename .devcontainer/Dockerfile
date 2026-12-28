# Pin the multi-architecture image to the Node release in .nvmrc.
FROM mcr.microsoft.com/devcontainers/javascript-node:24-bookworm@sha256:3c8ce4987c62687416c86d803e2bef2a193ed25b370ed4378992c3b154dd65d5

RUN test "$(node --version)" = "v24.22.3"

# https://code.visualstudio.com/remote/advancedcontainers/reduce-docker-warnings
ENV APT_KEY_DONT_WARN_ON_DANGEROUS_USAGE=DontWarn
ENV PATH="$PATH:/root/.foundry/bin"

# Install additional OS packages
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive && \
  apt-get --yes upgrade && \
  apt-get --yes install --no-install-recommends \
  curl sudo bash coreutils build-essential pkg-config libssl-dev clang

# install foundry - https://getfoundry.sh/
RUN curl --location https://foundry.paradigm.xyz | bash && \
  foundryup && \
  forge --version && \
  cast --version && \
  anvil --version

# Workaround for parallel building with forge with nx
# https://github.com/foundry-rs/foundry/issues/4736
RUN forge build

SHELL ["/bin/bash", "-c"]

# Use the packageManager pin from package.json without sourcing an interactive shell.
ENV PNPM_HOME="/root/.local/share/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
# The base image ships its own pnpm, so put Corepack's shims in the first PATH directory.
RUN mkdir -p "$PNPM_HOME" && \
  corepack enable --install-directory "$PNPM_HOME" && \
  corepack prepare pnpm@10.33.4 --activate && \
  test "$(pnpm --version)" = "10.33.4" && \
  pnpm config set store-dir "$PNPM_HOME/store" && \
  pnpm add --global nx
