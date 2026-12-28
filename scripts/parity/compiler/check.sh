#!/usr/bin/env bash
# The published @tevm/compiler@1.0.0-next.148 only exposes resolveArtifacts and
# resolveArtifactsSync. Build and pack the first version under comparison.
set -euo pipefail
cd "$(dirname "$0")/../../.."
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
revision=53cdb93e082230e7b3bbad180c1fcda7c406a572
curl --retry 3 -fsSL "https://codeload.github.com/evmts/tevm-bundler/tar.gz/$revision" |
    tar xz --strip-components=1 -C "$tmp"
(
    cd "$tmp"
    pnpm --filter '@tevm/compiler...' --filter "$(node -p 'require("./package.json").name')" install --frozen-lockfile --ignore-scripts
    pnpm --filter '@tevm/compiler...' run build:dist
    cd packages/compiler
    pnpm pack --pack-destination "$tmp" >/dev/null
    # Unpack by the original node_modules so the built package can resolve its
    # exact workspace dependencies without changing Tevm's install or lockfile.
    mkdir packed
    tar xzf "$tmp/tevm-compiler-1.0.0.tgz" --strip-components=1 -C packed
)
node "$root/scripts/parity/compiler/compare.mjs" "$tmp/packages/compiler/packed"
