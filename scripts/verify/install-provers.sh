#!/usr/bin/env bash
# Installs pinned, SHA-256-verified provers required by the verification gates on a CI runner:
# elan (which fetches the Lean release each specs/lean/*/lean-toolchain pins) and Z3.
#
# Usage: bash scripts/verify/install-provers.sh
# On GitHub Actions the installed bin directories are appended to GITHUB_PATH for later steps.
set -euo pipefail

ELAN_VERSION="v4.5.0"
Z3_VERSION="5.4.1"

verify_sha256() {
	local file="$1"
	local expected="$2"
	local actual
	if command -v sha256sum >/dev/null 2>&1; then
		actual="$(sha256sum "$file" | awk '{print $1}')"
	elif command -v shasum >/dev/null 2>&1; then
		actual="$(shasum -a 256 "$file" | awk '{print $1}')"
	else
		echo "install-provers: neither sha256sum nor shasum is available" >&2
		exit 1
	fi
	if [[ "$actual" != "$expected" ]]; then
		echo "install-provers: SHA-256 mismatch for $file (expected $expected, got $actual)" >&2
		exit 1
	fi
}

os="$(uname -s)"
arch="$(uname -m)"

if ! command -v lake >/dev/null 2>&1; then
	case "${os}:${arch}" in
		Linux:x86_64)
			elan_asset="elan-x86_64-unknown-linux-gnu.tar.gz"
			elan_sha256="797beeb1244d07a6887942f85b32b5c03339c5a69adbb24ffa6ca747eb6bd5e4"
			;;
		Linux:aarch64|Linux:arm64)
			elan_asset="elan-aarch64-unknown-linux-gnu.tar.gz"
			elan_sha256="bcbd317af7c5b6a14c55cbaa601045f4bd2513ec36ae38cc0764bd894e270695"
			;;
		Darwin:arm64|Darwin:aarch64)
			elan_asset="elan-aarch64-apple-darwin.tar.gz"
			elan_sha256="168e74a381e01c4d6d322f04dc72ab08fec416cbfb3aaa7805f209231f61acf6"
			;;
		Darwin:x86_64)
			elan_asset="elan-x86_64-apple-darwin.tar.gz"
			elan_sha256="bc2d0b6e303237480fe03080469f758748775a3f84d84c979e6ecce0517f425e"
			;;
		*)
			echo "install-provers: unsupported platform for elan: ${os}/${arch}" >&2
			exit 1
			;;
	esac
	elan_tmp="$(mktemp -d)"
	trap 'rm -rf "$elan_tmp"' EXIT
	elan_url="https://github.com/leanprover/elan/releases/download/${ELAN_VERSION}/${elan_asset}"
	curl -fsSL --retry 3 "$elan_url" -o "$elan_tmp/$elan_asset"
	verify_sha256 "$elan_tmp/$elan_asset" "$elan_sha256"
	tar -xzf "$elan_tmp/$elan_asset" -C "$elan_tmp"
	"$elan_tmp/elan-init" -y --default-toolchain none
	rm -rf "$elan_tmp"
	trap - EXIT
	export PATH="$HOME/.elan/bin:$PATH"
	if [[ -n "${GITHUB_PATH:-}" ]]; then echo "$HOME/.elan/bin" >>"$GITHUB_PATH"; fi
fi

if ! command -v z3 >/dev/null 2>&1; then
	case "${os}:${arch}" in
		Linux:x86_64)
			z3_dir="z3-${Z3_VERSION}-x64-glibc-2.39"
			z3_sha256="b548bac48ef2452b4e09ea2945cf4b011d5f43fcf39e4799df268ee7e0769d85"
			;;
		Linux:aarch64|Linux:arm64)
			z3_dir="z3-${Z3_VERSION}-arm64-glibc-2.38"
			z3_sha256="9e8f781f15a423ede5bd491b665966dbb607d9f9c4f9f9b502116f271d1b050f"
			;;
		Darwin:arm64|Darwin:aarch64)
			z3_dir="z3-${Z3_VERSION}-arm64-osx-13.3"
			z3_sha256="a4a878121e81dfc297d027dd0b51dc4f08feb4296d6ecace42bfbc87a29d6d58"
			;;
		Darwin:x86_64)
			z3_dir="z3-${Z3_VERSION}-x64-osx-13.3"
			z3_sha256="79e93b0564b82bf2c1b355df130bab543b1ff88d597c985632770fea05f1b249"
			;;
		*)
			echo "install-provers: unsupported platform for z3: ${os}/${arch}" >&2
			exit 1
			;;
	esac
	z3_asset="${z3_dir}.zip"
	z3_tmp="$(mktemp -d)"
	trap 'rm -rf "$z3_tmp"' EXIT
	z3_url="https://github.com/Z3Prover/z3/releases/download/z3-${Z3_VERSION}/${z3_asset}"
	curl -fsSL --retry 3 "$z3_url" -o "$z3_tmp/$z3_asset"
	verify_sha256 "$z3_tmp/$z3_asset" "$z3_sha256"
	if command -v unzip >/dev/null 2>&1; then
		unzip -q "$z3_tmp/$z3_asset" -d "$z3_tmp"
	else
		python3 -m zipfile -e "$z3_tmp/$z3_asset" "$z3_tmp"
	fi
	z3_install_root="$HOME/.local/opt/z3-${Z3_VERSION}"
	mkdir -p "$HOME/.local/bin" "$HOME/.local/opt"
	rm -rf "$z3_install_root"
	mv "$z3_tmp/$z3_dir" "$z3_install_root"
	chmod +x "$z3_install_root/bin/z3"
	ln -sf "$z3_install_root/bin/z3" "$HOME/.local/bin/z3"
	rm -rf "$z3_tmp"
	trap - EXIT
	export PATH="$HOME/.local/bin:$PATH"
	if [[ -n "${GITHUB_PATH:-}" ]]; then echo "$HOME/.local/bin" >>"$GITHUB_PATH"; fi
fi

# Resolve the pinned toolchain now, so the first gate does not pay for the download.
(cd "$(dirname "${BASH_SOURCE[0]}")/../../specs/lean/audit" && lake --version)
z3 --version
