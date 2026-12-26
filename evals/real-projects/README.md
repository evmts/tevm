# Real-project SDK evals

This suite asks Smithers to one-shot typed SDKs for six shipped Ethereum
projects. Each case receives only contract addresses, ABIs, and an SDK spec.
The hidden checker then imports the generated `sdk.ts` and runs it against a
Tevm fork of Ethereum mainnet at block `19,000,000`.

Use the [parent suite setup](../README.md#run) for the workspace build before scoring.
The cases use its local `tevm` package, `viem` and TypeScript. Candidate workspaces are retained under `.runs/` for
audit. Checkers are never copied into those workspaces.

Run suite validation:

```sh
node evals/real-projects/validate-suite.mjs
```

For scoring, set `TEVM_RPC_URLS_MAINNET` or, if unset, `RPC_URL` to an archive
endpoint that serves block 19,000,000. The checker uses the first nonempty URL
in the comma-separated list. Configure the Smithers CLI and set `EVAL_MODEL`
to an available model. Run all six cases from the repository root.
The runner resolves the report path relative to `evals/real-projects/`.

```sh
node evals/real-projects/runner.mjs \
  --output=results/latest.json
```

Use `--case=ens,uniswap-v3` to select cases. If the command exits non-zero,
first check that the report lists the cases you requested. A failed Smithers
launch skips the checker. Inspect `smithersExitCode`, `checkerExitCode` and
`failureMode` before counting a failure as an SDK miss.

## Rescoring retained candidates

`runner.mjs` scores a case only when it launches the worker itself. The
2026-07-28 run needed manual relaunches after Smithers admissions exited zero
without starting a worker, so the attempt counts and run ids for that run live
in `results/candidate-manifest.json`. `score-candidates.mjs` replays the hidden
checkers over the retained `.runs/` workspaces named by that manifest and writes
the scored report. This requires the original candidate directories listed
in the manifest. A fresh checkout contains only the records of the run.

```sh
node evals/real-projects/score-candidates.mjs \
  results/candidate-manifest.json results/rescored.json
```

The manifest records only launch bookkeeping (workdir, attempts, run id). Every
pass or fail in the report comes from re-executing the checkers against a live
Tevm fork, so the scoring step is reproducible and cannot inflate a result.

## Report

Both `runner.mjs` and `score-candidates.mjs` emit the same report schema, so
either output renders. To try it without launching a model, render the checked-in
July report. The output path is relative to your current directory.

```sh
node evals/real-projects/generate-report.mjs \
  results/gpt-5.6-sol-2026-07-28.json \
  ./report.html
```

`runner.mjs` counts successes on the current attempt in `passed`, even with
`--attempt-offset`. Check each case's `oneShotPassed` to distinguish a retry.
When rescoring, `score-candidates.mjs` counts only first-attempt successes in
`passed`. Both reports use `eventualPassed` for cases that pass the checker
regardless of the attempt count.
