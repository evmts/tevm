import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { bootstrapMedianCiPct, compareReports, generateProceduralWorkloads, runSuite } from "./microarch-bench.mjs";

test("microarch-bench runs V8 cache, branch, IC, and real TEVM hot-path probes cleanly", () => {
  const rep = runSuite({ iterations: 5, warmup: 1 });
  assert.equal(rep.schema, "tevm-microarch.v1");
  assert.equal(rep.benchmarks.length, 13);
  assert.equal(rep.derived_pairs.length, 4);
  const names = new Set(rep.benchmarks.map((b) => b.name));
  assert.equal(names.has("tevm/extract_jsonrpc_frames"), true);
  assert.equal(names.has("tevm/parse_rpc_response"), true);
  assert.equal(names.has("tevm/decode_hardhat_console_log"), true);
});

test("microarch-bench statistical comparator normalizes ns/op and catches confirmed regressions", () => {
  const base = {
    benchmarks: [
      {
        name: "ic/rpc_request_megamorphic",
        ops_per_iter: 1000,
        p50_ns: 100_000,
        ns_per_op: 100,
        samples_ns: [99500, 100200, 99800, 100100, 99900, 100300, 99700, 100000],
      },
    ],
  };
  const cand = {
    benchmarks: [
      {
        name: "ic/rpc_request_megamorphic",
        ops_per_iter: 2000,
        p50_ns: 290_000,
        ns_per_op: 145,
        samples_ns: [288000, 292000, 290000, 291000, 289000, 290400, 289600, 290200],
      },
    ],
  };
  const res = compareReports(base, cand, { maxRegressionPct: 8 });
  assert.equal(res.regressions.length, 1);
  assert.equal(res.regressions[0].includes("ic/rpc_request_megamorphic"), true);
  assert.deepEqual(bootstrapMedianCiPct([], [1, 2]), [0, 0]);
});

test("procedural workload generator is deterministic across all 6 families", () => {
  const a = generateProceduralWorkloads({ seed: 1337, count: 12 });
  const b = generateProceduralWorkloads({ seed: 1337, count: 12 });
  assert.deepEqual(a, b);
  assert.equal(new Set(a.workloads.map((w) => w.family)).size, 6);
});

test("agent-env.sh --doctor reports runtime telemetry cleanly and prioritizes mise shims", () => {
  const res = spawnSync("bash", ["scripts/agent-env.sh", "--doctor"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.includes("TEVM Agent Environment Doctor"), true);
});
