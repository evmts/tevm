#!/usr/bin/env bash
# Run in a disposable Linux environment without secrets. Executes the pinned upstream suite.
set -euo pipefail
export CI=true NO_COLOR=1
export HARNESS="$(cd -- "$(dirname -- "$0")" && pwd)"
BENCH="$(mktemp -d)"
export BENCH
trap 'rm -rf -- "$BENCH"' EXIT
CANDIDATE="$(realpath "${CANDIDATE:-$HARNESS}")"
export CANDIDATE
export RUNS="${RUNS:-6}" WORKERS="${WORKERS:-2}" PROFILE="${PROFILE:-0}" LEGACY="${LEGACY:-0}"
export REPLAY_ONLY="${REPLAY_ONLY:-0}"
if [[ "$REPLAY_ONLY" != 0 && "$REPLAY_ONLY" != 1 ]]; then
	echo "REPLAY_ONLY must be 0 or 1" >&2
	exit 2
fi
if [[ "$REPLAY_ONLY" == 1 && ( "$PROFILE" == 1 || "$LEGACY" == 1 ) ]]; then
	echo "REPLAY_ONLY cannot be combined with PROFILE or LEGACY" >&2
	exit 2
fi
export BEFORE=db7617a5eedf1c8f10ce96da1cbfdd190c9be7e4
export MERGE=5b5e8d2f44114cbf572dd771df7b4789ea398d11
unset FORK_RPC
node -e 'console.log({node:process.version,arch:process.arch,cpu:require("node:os").cpus()[0].model,parallelism:require("node:os").availableParallelism(),dispatch:process.env.TEVM_DISPATCH??"sync",mmap:process.env.MALLOC_MMAP_THRESHOLD_,trim:process.env.MALLOC_TRIM_THRESHOLD_})'
if [[ -n "${ZEVM_NATIVE_PATH:-}" ]]; then
	ZEVM_NATIVE_PATH="$(realpath "$ZEVM_NATIVE_PATH")"
	export ZEVM_NATIVE_PATH
	sha256sum "$ZEVM_NATIVE_PATH"
fi
sha256sum "$CANDIDATE/../../packages/node/dist/index.js"
cd "$BENCH"
git clone --quiet --no-checkout --filter=blob:none --single-branch --branch main \
	https://github.com/raycashxyz/deployoor.git source
cd source
git merge-base --is-ancestor "$MERGE" origin/main
test "$(git rev-parse "$MERGE^")" = "$BEFORE"
checkout_suite() {
	local variant=$1 commit=$2
	git worktree add -q --detach "$BENCH/$variant" "$commit"
	(
		cd "$BENCH/$variant"
		git log -1 --oneline
		test "$(pnpm --version)" = 10.18.3
		sha256sum pnpm-lock.yaml
		pnpm --filter deployoor install --frozen-lockfile --ignore-scripts --reporter=append-only > "$BENCH/$variant.install.log" 2>&1 || {
			tail -40 "$BENCH/$variant.install.log"; exit 1;
		}
		cd packages/deployoor
		node -e 'for (const p of ["viem","vitest","tevm","@nomicfoundation/edr"]) if (require("node:fs").existsSync("node_modules/"+p)) console.log(p,require("./node_modules/"+p+"/package.json").version)'
		cp test/evm-clients.ts "$BENCH/$variant.ts"
	)
}
checkout_suite edr "$MERGE"
if [[ "$LEGACY" == 1 ]]; then
	checkout_suite legacy "$BEFORE"
	git diff --exit-code "$BEFORE" "$MERGE" -- packages/deployoor/test \
		':!packages/deployoor/test/evm-clients.ts' ':!packages/deployoor/test/edr-parallel.test.ts'
fi
cd "$BENCH/edr/packages/deployoor"
node -e 'const edr=require("@nomicfoundation/edr");require("node:assert/strict").equal(edr.l1HardforkToString(edr.l1HardforkLatest()),"Osaka")'
node "$HARNESS/bench.mjs"
