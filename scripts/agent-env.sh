#!/usr/bin/env bash
# Deterministic Agent DevX Environment Bootstrap for evmts/tevm
# Usage:
#   source scripts/agent-env.sh
#   bash scripts/agent-env.sh --doctor
#   bash scripts/agent-env.sh -- node scripts/microarch-bench.mjs run
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail
fi

# Order lowest-priority first so each prepend puts mise shims FIRST in PATH.
for dir in \
  "/opt/homebrew/bin" \
  "$HOME/.bun/bin" \
  "$HOME/.local/bin" \
  "$HOME/.local/share/mise/shims"; do
  if [ -d "$dir" ]; then
    case ":$PATH:" in
      *":$dir:"*) PATH="$dir:${PATH//:$dir:/:}" ;;
      *) PATH="$dir:$PATH" ;;
    esac
  fi
done
export PATH

if [ "${1:-}" = "--doctor" ]; then
  missing=0
  for req in node pnpm bun; do
    if ! command -v "$req" >/dev/null 2>&1; then
      missing=1
    fi
  done
  echo "=== TEVM Agent Environment Doctor ==="
  echo "host:       $(uname -s) $(uname -m)"
  echo "node:       $(command -v node 2>/dev/null || echo missing) ($(node -v 2>/dev/null || echo n/a))"
  echo "pnpm:       $(command -v pnpm 2>/dev/null || echo missing) ($(pnpm -v 2>/dev/null || echo n/a))"
  echo "bun:        $(command -v bun 2>/dev/null || echo missing) ($(bun --version 2>/dev/null || echo n/a))"
  echo "smthrs:     $(command -v smthrs 2>/dev/null || echo missing) ($(smthrs --version 2>/dev/null || echo n/a))"
  echo "v8-flags:   --trace-ic --prof --cpu-prof (native Node V8 diagnostics)"
  if [ "$(uname -s)" = "Darwin" ]; then
    echo "pmu:        macos-xctrace-cpu-counters ($(command -v xcrun >/dev/null 2>&1 && echo available || echo missing))"
  elif [ -r /proc/sys/kernel/perf_event_paranoid ]; then
    echo "pmu:        linux-perf_event_paranoid=$(cat /proc/sys/kernel/perf_event_paranoid)"
  fi
  exit "$missing"
fi

if [ "${1:-}" = "--" ]; then
  shift
  exec "$@"
fi
