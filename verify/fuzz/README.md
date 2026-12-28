# Block subscription replay

From the repository root, use the Node version in `.nvmrc`. The standalone check needs no
package installation, native engine, RPC endpoint, or network.

```sh
FUZZ_SEED=1227 node --test verify/fuzz/block-poller.test.mjs
python3 verify/smt/run_smt_suite.py --check
python3 verify/smt/test_run_smt_suite.py
```

The first command runs an explicit regression sequence followed by 512 seeded choices.
Each poll compares block fetches, emitted heights, errors and baseline status with a
range model. It replaces listeners during both backend awaits, rewinds the head and
retries failures around the 64-block boundary. Polls are serialized with interval ticks
disabled. This does not exercise timer scheduling or backend concurrency.

Replay a failure by replacing 1227 with the reported unsigned 32-bit seed. Save the
revision, seed, failing step and assertion diff. A passing run reports a nonzero
`poller steps` count. The full `pnpm fuzz:campaign` records this as `vectors.poller`
across seeds and requires the other stages' Lean, workspace and native dependencies.

The Python suite needs Z3 on PATH. Its source-pinned SMT models prove that a missing
or throwing fetch retries the same height under an unchanged head and subscription,
and that a stale fetch cannot emit or advance the post-clamp cursor. The proof queries
must be unsatisfiable and their premise checks satisfiable. The final command checks
the suite's drift detection. These proofs cover the modeled fetch step. The seeded
test checks the JavaScript implementation against the expected behavior.
