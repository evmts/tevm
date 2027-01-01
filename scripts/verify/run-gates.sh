#!/usr/bin/env bash
# Runs the verification gates by name. CI workflows and container runs call this
# script, so a gate has one definition.
#
# Usage: bash scripts/verify/run-gates.sh <gate>...
#
#   safety     SAFETY.md zero-drift linter
#   smt        SMT suite: pins, constants, proof files, z3; then its fail-closed self-test
#   lean       source audit, `lake build` of every specification with zero warnings,
#              and the build-time axiom audit in specs/lean/audit
#   lean-fuzz  the five Lean differential suites against the live implementation
#   fuzz       multi-seed stateful differential and adversarial campaign
#   bench      benchmark suite with the zero-tolerance parity gate
#
# `safety` and `smt` need python3 (and z3). `lean` needs lake. The others also need the
# installed workspace, built packages, and the native addon.
# Reports are written to artifacts/verify/ (git-ignored).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
mkdir -p artifacts/verify
[[ $# -gt 0 ]] || {
	sed -n '2,17p' "${BASH_SOURCE[0]}" >&2
	exit 2
}

lean_build() {
	local dir="$1" log
	log="$(mktemp)"
	trap 'rm -f "$log"' RETURN
	(cd "specs/lean/$dir" && lake build) >"$log" 2>&1 || {
		cat "$log"
		echo "lean: lake build failed in specs/lean/$dir" >&2
		return 1
	}
	if grep -Eq '^(warning|error)|declaration uses .sorry.' "$log"; then
		cat "$log"
		echo "lean: specs/lean/$dir built with warnings" >&2
		return 1
	fi
	grep -E '^info: .*audit:' "$log" || true
	echo "lean: specs/lean/$dir built with zero warnings"
}

for gate in "$@"; do
	echo "=== gate: $gate ==="
	case "$gate" in
	safety)
		python3 scripts/check-safety-audit.py --json artifacts/verify/safety.json
		;;
	smt)
		python3 verify/smt/run_smt_suite.py --check --json artifacts/verify/smt.json
		python3 verify/smt/test_run_smt_suite.py
		;;
	lean)
		python3 scripts/verify/check-lean-specs.py --json artifacts/verify/lean.json
		for dir in engine host primitives protocol transition audit; do
			lean_build "$dir"
		done
		node --test --test-concurrency=1 scripts/test-support/release-history/*.test.mjs
		ELAN_TOOLCHAIN="$(cat specs/lean/engine/lean-toolchain)" node scripts/test-support/release-history/proof.mjs
		;;
	lean-fuzz)
		voltaire_dir="${VOLTAIRE_DIR:-$root/../voltaire}"
		if [[ -d "$voltaire_dir" ]]; then
			if [[ ! -d "$voltaire_dir/packages/voltaire-ts/node_modules" ]]; then
				(cd "$voltaire_dir" && pnpm install --frozen-lockfile)
			fi
			if [[ ! -f "$voltaire_dir/packages/voltaire-ts/dist/primitives/FeeMarket/index.js" ]]; then
				(cd "$voltaire_dir" && pnpm --filter @tevm/voltaire run build:dist)
			fi
		fi
		node --test specs/lean/transition/diff-fuzz.test.mjs specs/lean/host/diff-fuzz.test.mjs \
			specs/lean/engine/diff-fuzz.test.mjs specs/lean/protocol/diff-fuzz.test.mjs \
			specs/lean/primitives/diff-fuzz.test.mjs
		node packages/server/test/runHistoricalRuntime.mjs
		;;
	fuzz)
		node verify/fuzz/run-campaign.mjs --json artifacts/verify/fuzz.json
		;;
	bench)
		node --test bench/stats.test.mjs bench/deployoor/replay.test.mjs
		node bench/run.mjs --json artifacts/verify/bench.json
		;;
	*)
		echo "unknown gate: $gate" >&2
		exit 2
		;;
	esac
done
echo "=== gates passed: $* ==="
