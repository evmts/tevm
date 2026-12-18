#!/usr/bin/env bash
# Prepares a clean Linux container (or CI runner without the composite setup action)
# for the verification gates: pinned Flows source, pinned native sibling sources,
# the Zig release mise.toml pins, a frozen install, and the native ZEVM addon.
#
# Usage: bash scripts/verify/bootstrap-container.sh [pnpm install arguments...]
# Example (verification gates only, skips the docs and site workspaces):
#   bash scripts/verify/bootstrap-container.sh --include-workspace-root \
#     --filter './packages/**' --filter './extensions/**' --filter ./tevm --filter './test/**' --filter ./scripts
# Idempotent: every step skips work that is already present.
#
# Requirements the script checks but does not install: git, curl, Node, pnpm, and cargo
# (ZEVM links Rust crates). The checkout must not sit directly under `/`: the sibling
# repositories are workspace members at `../zevm`, and pnpm installs nothing when the
# workspace's common ancestor is the filesystem root.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"

[[ "$(dirname "$root")" != "/" ]] || {
	echo "bootstrap-container: move the checkout below a parent directory (for example /w/tevm); ../zevm must not be /zevm" >&2
	exit 1
}
command -v cargo >/dev/null 2>&1 || {
	echo "bootstrap-container: cargo is required to build the native ZEVM addon" >&2
	exit 1
}

pin() { node -e "const p=require('./factory/policy.json');console.log(p.toolchain.flows.$1)"; }

# 1. vendor/flows at the gitlink factory/policy.json records.
if [[ ! -f vendor/flows/package.json ]]; then
	rm -rf vendor/flows
	git init -q vendor/flows
	git -C vendor/flows remote add origin "$(pin repository)"
	git -C vendor/flows fetch -q --depth 1 origin "$(pin revision)"
	git -C vendor/flows checkout -q --detach FETCH_HEAD
fi
[[ "$(git -C vendor/flows rev-parse HEAD)" == "$(pin revision)" ]] || {
	echo "vendor/flows is not at the policy pin" >&2
	exit 1
}

# 2. ../zevm, ../voltaire, ../guillotine-mini, ../guillotine at factory/native-dependencies.json.
node scripts/factory/checkout-native.mjs --build-only

# 3. The Zig release mise.toml pins. mise is used when present; otherwise the
#    official tarball for the same version is unpacked into /opt/zig-<version>.
zig_version="$(sed -n 's/^zig = "\(.*\)"$/\1/p' mise.toml)"
if ! command -v zig >/dev/null 2>&1 || [[ "$(zig version)" != "$zig_version" ]]; then
	if command -v mise >/dev/null 2>&1; then
		MISE_YES=1 mise install zig
		ln -sf "$(mise which zig)" /usr/local/bin/zig
	else
		arch="$(uname -m)"
		[[ "$arch" == "arm64" ]] && arch="aarch64"
		dest="/opt/zig-$zig_version"
		if [[ ! -x "$dest/zig" ]]; then
			case "${zig_version}:${arch}" in
				0.15.2:x86_64)
					zig_sha256="02aa270f183da276e5b5920b1dac44a63f1a49e55050ebde3aecc9eb82f93239"
					;;
				0.15.2:aarch64)
					zig_sha256="958ed7d1e00d0ea76590d27666efbf7a932281b3d7ba0c6b01b0ff26498f667f"
					;;
				*)
					echo "bootstrap-container: no pinned SHA-256 recorded for zig ${zig_version} (${arch})" >&2
					exit 1
					;;
			esac
			tarball="$(mktemp)"
			trap 'rm -f "$tarball"' EXIT
			curl -fsSL --retry 3 "https://ziglang.org/download/$zig_version/zig-$arch-linux-$zig_version.tar.xz" -o "$tarball"
			actual_sha256="$(sha256sum "$tarball" | awk '{print $1}')"
			if [[ "$actual_sha256" != "$zig_sha256" ]]; then
				echo "bootstrap-container: Zig SHA-256 mismatch (expected $zig_sha256, got $actual_sha256)" >&2
				exit 1
			fi
			mkdir -p "$dest"
			tar -xJf "$tarball" --strip-components=1 -C "$dest"
			rm -f "$tarball"
			trap - EXIT
		fi
		# /proc/self/exe resolves the link, so Zig still finds its lib directory.
		ln -sf "$dest/zig" /usr/local/bin/zig
	fi
fi
[[ "$(zig version)" == "$zig_version" ]] || {
	echo "expected Zig $zig_version" >&2
	exit 1
}

# 4. Frozen install (postinstall builds vendor/flows), then the native addon.
# postinstall (scripts/factory/build-vendored.mjs) runs build-native.mjs.
pnpm install --frozen-lockfile "$@"

echo "bootstrap-container: ready (zig $zig_version, node $(node -v))"
