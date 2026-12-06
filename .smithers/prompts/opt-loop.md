# TEVM V8 / RPC Performance & Microarchitecture Optimization Loop

Use this repeatable loop whenever optimizing JS/TS hot paths, JSON-RPC dispatchers, ABI/RLP codecs, or ZEVM bridge crossings.

## 1. Baseline & Procedural Workloads
```sh
bash scripts/agent-env.sh --doctor
node scripts/observability-lint.mjs
node scripts/microarch-bench.mjs run --iterations 15 --warmup 3 --check-invariants --json-out /tmp/tevm-before.json
node scripts/microarch-bench.mjs generate --seed 1337 --count 12 --out /tmp/tevm-workloads.json
```

## 2. Diagnose V8 IC, Cache & Branch Bottlenecks
- Inspect `penalty/v8_ic_megamorphic` for polymorphic/megamorphic hidden-class deopts (`node --trace-ic` on focused benchmarks).
- Inspect `knee/evm_word_table_l3_vs_l1` and `knee/pointer_chase_4mb_vs_16kb` for working-set cache pressure.
- Inspect `penalty/header_tag_branch` for branch-misprediction sensitivity.

## 3. Prove & Gate
```sh
node scripts/microarch-bench.mjs run --iterations 15 --warmup 3 --check-invariants --json-out /tmp/tevm-after.json
node scripts/microarch-bench.mjs compare /tmp/tevm-before.json /tmp/tevm-after.json --max-regression-pct 8
node --test scripts/devx-tools.test.mjs
node evals/validate-suite.mjs
```
Keep a change ONLY when Mann-Whitney U (`p < 0.05`) and 95% bootstrap CI confirm a genuine improvement without regressing RPC wire contracts or eval suite checks.
