# syntax=docker/dockerfile:1
FROM node:24.22.3-bookworm AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="/root/.local/bin:/root/.cargo/bin:/root/.local/share/mise/shims:$PNPM_HOME:$PATH"
RUN apt-get update && apt-get install -y --no-install-recommends clang libclang-dev libssl-dev unzip xz-utils \
    && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL https://mise.run | sh \
    && curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal \
    && corepack enable

WORKDIR /app
COPY mise.toml ./
RUN mise trust && mise install

FROM base AS dev
ENV NX_DAEMON="false" NX_NO_CLOUD="true"
COPY . .

# The build context has no parent .git directory. Materialize the exact
# submodule revision with its own HEAD for build-vendored.mjs.
RUN revision="$(node -p "require('./factory/policy.json').toolchain.flows.revision")" \
    && repository="$(node -p "require('./factory/policy.json').toolchain.flows.repository")" \
    && rm -rf vendor/flows \
    && git init vendor/flows \
    && git -C vendor/flows fetch --depth=1 "$repository" "$revision" \
    && git -C vendor/flows checkout --detach FETCH_HEAD \
    && test "$(git -C vendor/flows rev-parse HEAD)" = "$revision"

# pnpm resolves the sibling ZEVM workspace before postinstall builds Flows
# and the native addon. Keep the mise toolchain active in sibling directories.
RUN node scripts/factory/checkout-native.mjs --build-only
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    mise exec -- pnpm install --frozen-lockfile \
    && test -s ../zevm/npm/zevm/native/zevm.node \
    && test -s factory/native-addon.sha256

RUN pnpm run build:dist --parallel=2 && test -s packages/node/dist/index.js
RUN pnpm run build:types --parallel=2 && test -s packages/node/dist/index.d.ts

CMD ["pnpm", "run", "test:coverage"]
