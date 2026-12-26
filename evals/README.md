# tevm one-shot LLM evals

This suite measures whether one model prompt can produce working code for real tevm tasks. The 25 cases use the local [Tevm workspace package](../tevm/package.json). Every case has a prompt, declared starting fixtures, and a deterministic checker that executes the candidate. No score comes from the model judging itself.

## Check the suite

From the repository root, use the Node version in [`.nvmrc`](../.nvmrc).
These checks read the case definitions, fixtures and checker paths. They need
no dependency install, model access or RPC endpoint.

```sh
node evals/validate-suite.mjs
node evals/real-projects/validate-suite.mjs
```

Expect 25 cases including 10 hard cases, and six [SDK cases](real-projects/README.md)
at block `19000000`. A missing fixture or checker stops validation and names
the affected case.

## Run

Follow the [workspace quick start](../CONTRIBUTING.md#quick-start) through
dependency installation. Then build the host packages from the repository
root before scoring either suite.

```sh
pnpm build:host
```

Installation builds the native addon and Flows CLI. The separate
[host build](../scripts/factory/build-host.mjs) creates the package outputs
that `tevm` re-exports, including `@tevm/memory-client`. If a checker reports
a missing `dist` file after a clean install, rerun the host build.

The evaluator links `tevm` through pnpm's `workspace:^` protocol. If npm reports
`EUNSUPPORTEDPROTOCOL`, run the workspace bootstrap from the repository root.
The runner reads the version from `tevm/package.json` and links each candidate
to `evals/node_modules`.

With an authenticated Codex CLI, set `EVAL_MODEL` to a model available on your
account. Run every case and save the report under `evals/results/`.

```sh
node evals/runner.mjs --model="$EVAL_MODEL" --concurrency=2 --output=results/latest.json
```

The command prints one `PASS` or `FAIL` line per case and exits non-zero if any case misses. Check the report before interpreting a non-zero exit. A scored miss and a failed model process both return a non-zero status. Set `RPC_URL` to an archive-capable Ethereum endpoint if the default public endpoint is unavailable. Mainnet cases fork block `20,000,000`.

## Historical result

In the July 27, 2026 run of the earlier 22-case suite, `gpt-5.6-sol` passed 19 of 22 cases (86.4%). All three misses were the pinned mainnet fork cases, which fail inside tevm on a KZG-uninitialized 4844 blob transaction.

## Focused runs

Run just one case and keep the full suite report intact.

```sh
node evals/runner.mjs --case=deploy-source-read --model="$EVAL_MODEL" --output=results/deploy.json
```

Candidate workspaces are retained under `evals/.runs/` as audit scratch so failures can be diagnosed. They are not suite inputs. `evals/node_modules/` is installation scratch. Both may be left in a shared checkout and are listed here intentionally.

If a checker bug is corrected, rescore the retained candidates without giving the model another attempt:

```sh
node evals/rescore.mjs results/latest.json
```

## Case format

`suite.jsonl` has one JSON object per case:

- `prompt` is the complete task-specific prompt.
- `fixtures` lists files copied into the clean candidate directory in addition to `fixtures/_base`.
- `checker` names a case-specific Node script that exits zero only when the produced code runs and satisfies the assertions.
- `difficulty` is descriptive metadata. Hard cases provide intentional headroom.

Checkers also require task-relevant tevm API usage in source. This prevents a candidate from passing by printing the expected value without executing tevm.
