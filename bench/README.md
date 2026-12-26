# TEVM benchmark suite

`node bench/run.mjs` times six workloads through four execution paths and fails when any path disagrees with another.

| Path | What runs |
| --- | --- |
| `raw` | `engine.rpc(json)`: the serialized JSON-RPC path `@tevm/server` uses |
| `request` | `engine.request({ method, params })` |
| `viem` | `createMemoryClient().request()`: a viem client over the engine transport |
| `local` | The baseline with no engine: a JavaScript model of the same state and viem's `keccak256` |

## Parity gate

Every read contributes to the ordered result digest after timing. Each workload returns one canonical result per round. All four paths must return the same value in every round, warm and cold. One mismatch exits with status 1. The gate has no tolerance: results are compared as strings.

The `local` path makes the gate a correctness check, not only a consistency check. The native engine's balances, storage reads, `eth_call` return data, snapshot reverts, transfer receipts, and Keccak-256 digests must equal the values a reference model and viem compute independently.

## Timing method

- **Interleaved rounds.** Each round runs every path once per workload. The path order rotates each round, so a change in machine load spreads over all paths.
- **Warm samples** reuse one engine per path. One untimed pass runs first. The unit is nanoseconds per operation.
- **Cold samples** create an engine, set up state, run 10 operations, and close it. The unit is nanoseconds per run, including engine construction.
- **Statistics.** Each row reports the sample count, median, p95, p99, and interquartile range.

## Run it

```sh
pnpm build:dist
node bench/run.mjs --json artifacts/bench-parity.json
node bench/run.mjs --quick            # 6 warm and 3 cold rounds
node --test bench/*.test.mjs          # statistics, parity, and CLI helpers
```

Options: `--rounds N` (default 40), `--cold-rounds N` (default 15), `--ops N` (default 200 operations per warm sample). Use positive integers for operations and non-negative integers for rounds. At least one mode must have a measured round. The JSON writer creates missing parent directories.

Compare medians from the same machine only. The existing Vitest benchmarks (`pnpm bench`) track per-package regressions against `benchmarks/baseline.json`; this suite checks cross-path parity and reports tail latency.
