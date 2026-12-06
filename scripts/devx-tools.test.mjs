import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { compareReports, generateProceduralWorkloads, runSuite } from "./microarch-bench.mjs";

test("microarch-bench runs V8 cache, branch, and IC probes cleanly", () => {
  const rep = runSuite({ iterations: 5, warmup: 1 });
  assert.equal(rep.schema, "tevm-microarch.v1");
  assert.equal(rep.benchmarks.length, 10);
  assert.equal(rep.derived_pairs.length, 4);
});

test("microarch-bench statistical comparator catches confirmed IC/cache regressions", () => {
  const base = {
    benchmarks: [
      { name: "ic/rpc_request_megamorphic", p50_ns: 100_000, samples_ns: [99500, 100200, 99800, 100100, 99900, 100300, 99700, 100000] },
    ],
  };
  const cand = {
    benchmarks: [
      { name: "ic/rpc_request_megamorphic", p50_ns: 145_000, samples_ns: [144000, 146000, 145000, 145500, 144500, 145200, 144800, 145100] },
    ],
  };
  const res = compareReports(base, cand, { maxRegressionPct: 8 });
  assert.equal(res.regressions.length, 1);
  assert.equal(res.regressions[0].includes("ic/rpc_request_megamorphic"), true);
});

test("procedural workload generator is deterministic across all 6 families", () => {
  const a = generateProceduralWorkloads({ seed: 1337, count: 12 });
  const b = generateProceduralWorkloads({ seed: 1337, count: 12 });
  assert.deepEqual(a, b);
  assert.equal(new Set(a.workloads.map((w) => w.family)).size, 6);
});

test("agent-env.sh --doctor reports runtime telemetry cleanly", () => {
  const res = spawnSync("bash", ["scripts/agent-env.sh", "--doctor"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.includes("TEVM Agent Environment Doctor"), true);
});
