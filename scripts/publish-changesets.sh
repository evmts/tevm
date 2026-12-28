#!/usr/bin/env bash
set -euo pipefail

verify_only=false
if [[ $# == 1 && "$1" == --verify-only ]]; then
	verify_only=true
elif [[ -f .changeset/.publish-hold ]]; then
	echo "npm publication is on hold:" >&2
	cat .changeset/.publish-hold >&2
	exit 1
else
	for arg in "$@"; do
		if [[ "$arg" == --verify-only ]]; then
			echo "--verify-only must be used alone." >&2
			exit 2
		fi
	done
fi

# Hold ownership across both preparation and publication. A leftover backup
# from a previous interrupted run belongs to manual --restore.
lock=.changeset/.publish-prep-lock
mkdir "$lock"
trap 'rmdir "$lock"' EXIT
if [[ -e .changeset/.publish-prep-backup.json ]]; then
	echo "Publish backup already exists. Run --restore before publishing." >&2
	exit 1
fi

pnpm install
nx run-many --target=build:dist,build:types --skip-nx-cache
# The public CLI compiles against the library declarations.
pnpm --filter @tevm/cli build

publisher=
archives=
cleanup() {
	local status=$?
	trap - EXIT
	trap '' INT TERM
	if [[ -n "$publisher" ]]; then
		kill -TERM -- "-$publisher" 2>/dev/null || true
		wait "$publisher" 2>/dev/null || true
	fi
	node scripts/prepare-changeset-publish.mjs --restore || status=$?
	if [[ -n "$archives" ]]; then
		rm -rf -- "$archives" || status=$?
	fi
	rmdir "$lock" || status=$?
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# The gate below packs each package once into this private directory. Every
# publish layer then uploads those archives. The wrapper never repacks while
# TEVM_PUBLISH_ARCHIVE_DIR is set, and it needs the manifest digest that only
# a passing gate records.
archives="$(mktemp -d "${TMPDIR:-/tmp}/tevm-release-archives.XXXXXXXX")"
archives="$(cd "$archives" && pwd -P)"
case "$archives/" in
	"$(pwd -P)/"*)
		echo "Release archives must stay outside the checkout. Point TMPDIR elsewhere." >&2
		exit 1
		;;
esac
chmod 700 "$archives"
export TEVM_PUBLISH_ARCHIVE_DIR="$archives"
unset TEVM_PUBLISH_MANIFEST_SHA256

checks=(--check-dist --check-registry)
if [[ "$verify_only" == false && "${NODE_ENV:-}" == test && "${TEVM_SKIP_REGISTRY_CHECK:-}" == 1 ]]; then
	checks=(--check-dist --skip-registry)
fi
node scripts/prepare-changeset-publish.mjs --apply --ordered "${checks[@]}"
if [[ ${checks[1]} == --check-registry ]]; then
	node scripts/verify-published-zevm.mjs
	node scripts/factory/verify-publish-smoke.mjs --pack --archive-dir "$archives"
	TEVM_PUBLISH_MANIFEST_SHA256="$(node scripts/factory/verify-publish-smoke.mjs --archive-digest "$archives")"
	export TEVM_PUBLISH_MANIFEST_SHA256
fi
if [[ "$verify_only" == true ]]; then
	echo "Release rehearsal passed (manifest SHA-256: $TEVM_PUBLISH_MANIFEST_SHA256). Nothing published."
	exit 0
fi
export TEVM_REAL_PNPM="$(command -v pnpm)"
export PATH="$PWD/scripts/pnpm-publish-wrapper:$PATH"
# A separate process group lets a signal to this shell stop publish and its children.
set -m
node scripts/publish-changeset-layers.mjs "$@" &
publisher=$!
status=0
wait "$publisher" || status=$?
publisher=
exit "$status"
