#!/usr/bin/env bash
# Installs the provers the verification gates need on a CI runner: elan (which fetches the
# Lean release each specs/lean/*/lean-toolchain pins) and Z3.
#
# Usage: bash scripts/verify/install-provers.sh
# On GitHub Actions the elan bin directory is appended to GITHUB_PATH for later steps.
set -euo pipefail

if ! command -v lake >/dev/null 2>&1; then
	curl -fsSL --retry 3 https://elan.lean-lang.org/elan-init.sh | sh -s -- -y --default-toolchain none
	export PATH="$HOME/.elan/bin:$PATH"
	if [[ -n "${GITHUB_PATH:-}" ]]; then echo "$HOME/.elan/bin" >>"$GITHUB_PATH"; fi
fi

if ! command -v z3 >/dev/null 2>&1; then
	if command -v apt-get >/dev/null 2>&1; then
		sudo_cmd=""
		if [[ "$(id -u)" != "0" ]]; then sudo_cmd="sudo"; fi
		$sudo_cmd apt-get update -qq
		$sudo_cmd apt-get install -y -qq --no-install-recommends z3
	elif command -v brew >/dev/null 2>&1; then
		brew install z3
	else
		echo "install-provers: install z3 and rerun" >&2
		exit 1
	fi
fi

# Resolve the pinned toolchain now, so the first gate does not pay for the download.
(cd "$(dirname "${BASH_SOURCE[0]}")/../../specs/lean/audit" && lake --version)
z3 --version
