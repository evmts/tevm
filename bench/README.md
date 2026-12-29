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

## Deployoor

[Deployoor PR 47](https://github.com/raycashxyz/deployoor/pull/47) switched its in-memory EVM to EDR. The core tests define their own provider, independent of the published testing package. The [runner](deployoor/run.sh) checks out the merge in a temporary directory, verifies the original helper digest and replaces only its provider construction and request bridge. It keeps the four local signers, viem clients, transport retry policy and test assertions. ZEVM funds the same accounts and six additional dev accounts. No remote chain or shared state is needed.

Run on disposable Linux without credentials, with this checkout's built packages and the native addon available. The command downloads pinned upstream code and installs from its frozen lockfile. Use the project's Node version, Git, and a pnpm launcher that honors Deployoor's pinned pnpm 10.18.3. Pass an absolute path to the built native addon to compare a specific revision.

```sh
node --test bench/node-import.test.mjs bench/deployoor/replay.test.mjs
REPLAY_ONLY=1 RUNS=40 bash bench/deployoor/run.sh
ZEVM_NATIVE_PATH=../zevm/zig-out/npm/native/zevm.node \
  RUNS=6 WORKERS=2 PROFILE=1 LEGACY=1 bash bench/deployoor/run.sh | tee deployoor.log
```

- `full` runs all 255 tests on EDR and the [Tevm adapter](deployoor/provider.mjs). `evm` runs the five files importing the helper, including the test of twelve parallel chains. Set `EVM_ONLY=1` to omit `full`.
- `LEGACY=1` first compares the 254 shared tests on the parent and merge with their original lockfiles. It excludes the newly added parallel test from both. This measures the historical migration, including dependency and integration changes.
- One warmup per engine precedes alternating fresh Vitest processes. Every run must pass the pinned test identifier and outcome digest. `wallMs` includes startup and imports. `assertionMs` and `evmAssertionsMs` sum case durations across workers and exclude module initialization. The latter covers every case in the five files, including cases that issue no RPC.
- `PROFILE=1` adds separate instrumented runs. `methods` measures time awaiting each provider request or client constructor. Concurrent durations overlap. `samples` counts V8 CPU samples, which cannot attribute time inside a native worker. Neither contributes to the timed medians.
- The adapter opts into `nativeDispatch: 'sync'` inside isolated workers. Use `TEVM_DISPATCH=async` for the default. Use identical environment variables for both engines. Keep source and addon revisions, worker count and platform with the results.
- Use `REPLAY_ONLY=1` for a quick provider comparison. It runs the 43 EVM cases once on EDR to collect the trace and skips timed Vitest and CPU profiling. Use it separately from `PROFILE=1` and `LEGACY=1`.
- In replay-only and profile modes, an untimed capture stores the 384 requests from the EDR run in the temporary checkout. The `replay` rows measure at least 21 rotating, interleaved repetitions in one warm process, each starting 27 fresh chains. The requests, including 49 signed transactions, run serially per chain. This isolates provider work from viem signing, imports, Vitest and parallel scheduling. Tevm teardown is included. The upstream EDR bridge has no explicit close.
- Replay compares results including gas estimates, transaction hashes, receipt status, gas used, logs, contract addresses, call data and nonce reads. It validates unsupported-method and revert errors separately. It checks block number and gas limit on block reads and validates fee suggestions as hex, since block metadata and fee policy can differ. The runner checks the trace hash before playback and the normalized answer hash after every pass, including EDR and warmups. Both hashes are pinned to the migration commit. A mismatch aborts the run. The runner prints digests and discards the captured requests at exit.
