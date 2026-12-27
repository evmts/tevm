import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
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

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "tevm-devx-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("benchmark comparison reports missing cases without rejecting additions", (t) => {
  const cwd = fixture(t);
  const baseline = { benchmarks: [{ name: "tevm/probe", p50_ns: 10 }] };
  const empty = { benchmarks: [] };
  const extra = { benchmarks: [...baseline.benchmarks, { name: "new", p50_ns: 10 }] };
  writeFileSync(join(cwd, "base.json"), JSON.stringify(baseline));
  writeFileSync(join(cwd, "candidate.json"), JSON.stringify(empty));
  const cli = join(import.meta.dirname, "microarch-bench.mjs");
  const result = spawnSync(process.execPath, [cli, "compare", "base.json", "candidate.json"], { cwd, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /MISS tevm\/probe/);
  assert.deepEqual(compareReports(baseline, empty).missing, ["tevm/probe"]);
  assert.deepEqual(compareReports(baseline, extra).missing, []);
});

test("benchmark calibration reports unavailable hot-path imports", (t) => {
  const cwd = fixture(t);
  const script = "scripts/microarch-bench.mjs";
  mkdirSync(join(cwd, "scripts"));
  copyFileSync(join(import.meta.dirname, "microarch-bench.mjs"), join(cwd, script));
  const result = spawnSync(process.execPath, [script, "run", "--iterations", "1", "--warmup", "0"], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /TEVM hot-path probes unavailable.*Cannot find module/);
});

test("barrel generation requires an explicit directory and separates type-only modules", async (t) => {
  const cwd = fixture(t);
  const script = join(import.meta.dirname, "createBarrelFiles.ts");
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  const src = join(cwd, "src");
  mkdirSync(join(src, "nested"), { recursive: true });
  writeFileSync(join(cwd, "package.json"), '{"type":"module"}');
  for (const file of ["README.md", "ignore.spec.js", "skip.test.ts", "other.spec.extra.js", "index.ts", "index.js"]) {
    writeFileSync(join(src, file), "");
  }
  writeFileSync(join(src, "Foo.ts"), "export type Foo = string");
  writeFileSync(join(src, "bar.d.ts"), "export declare const bar: number");
  writeFileSync(join(src, "bar.js"), "export const bar = 1");
  writeFileSync(join(src, "reindex.js"), "export const reindex = 2");
  assert.notEqual(run().status, 0);
  assert.equal(existsSync(join(cwd, "index.js")), false);
  assert.equal(existsSync(join(cwd, "index.ts")), false);
  for (let i = 0; i < 2; i++) {
    const result = run("src");
    assert.equal(result.status, 0, result.stderr);
    const runtime = 'export * from "./bar.js"\nexport * from "./reindex.js"\n';
    assert.equal(readFileSync(join(src, "index.js"), "utf8"), runtime);
    assert.equal(readFileSync(join(src, "index.ts"), "utf8"), `export type * from "./Foo.js"\n${runtime}`);
  }
  assert.deepEqual({ ...await import(pathToFileURL(join(src, "index.js")).href) }, { bar: 1, reindex: 2 });
});

function workflowFixture(t) {
  const cwd = fixture(t);
  for (const dir of ["scripts", ".github/workflows", "evals", "packages/foo/scripts"]) {
    mkdirSync(join(cwd, dir), { recursive: true });
  }
  const script = "scripts/observability-lint.mjs";
  copyFileSync(join(import.meta.dirname, "observability-lint.mjs"), join(cwd, script));
  for (const file of ["scripts/agent-env.sh", "scripts/microarch-bench.mjs", "evals/validate-suite.mjs", "packages/foo/scripts/gen.ts"]) {
    writeFileSync(join(cwd, file), "");
  }
  const run = () => spawnSync(process.execPath, [script], { cwd, encoding: "utf8" });
  const docs = join(cwd, "README.md");
  writeFileSync(docs, "See ./packages/foo/scripts/gen.ts and https://example.invalid/scripts/unrelated.ts");
  const workflow = join(cwd, ".github/workflows/claude-test.yml");
  return { workflow, run, docs };
}

test("observability lint checks top-level PR triggers and complete local script paths", (t) => {
  const { workflow, run, docs } = workflowFixture(t);
  writeFileSync(workflow, "on: pull_request_review\njobs:\n  pull_request: {}\n");
  const result = run();
  assert.equal(result.status, 0, result.stdout);
  writeFileSync(workflow, "on: { push: { branches: [pull_request] } }\n");
  assert.equal(run().status, 0);
  for (const trigger of [
    "on: pull_request",
    "on: [push, pull_request]",
    "on:\n  [push, pull_request]",
    "'on':\n  - pull_request_target",
    "on:\n  pull_request:",
    'on: { "pull_request_target": {} }',
  ]) {
    writeFileSync(workflow, `${trigger}\n`);
    const invalid = run();
    assert.equal(invalid.status, 1);
    assert.match(invalid.stdout, /missing concurrency group/);
  }
  writeFileSync(workflow, "on: pull_request\nconcurrency:\n  group: pr\n  cancel-in-progress: true\n");
  writeFileSync(docs, "Use ./scripts/missing.ts and packages/foo/scripts/missing.py");

  const missing = run();
  assert.match(missing.stdout, /references missing file: scripts\/missing.ts/);
  assert.match(missing.stdout, /references missing file: packages\/foo\/scripts\/missing.py/);
  assert.match(missing.stdout, /\[PASS\] workflow_hygiene/);
});

test("prompt discovery excludes generated Markdown and directories", async (t) => {
  const { listPromptFiles } = await import("./lib/promptFiles.mjs");
  const cwd = fixture(t);
  mkdirSync(join(cwd, "folder.md"));
  for (const file of ["a.md", "a-enhanced.md", "a-enhanced-enhanced.md", "ignore.txt"]) writeFileSync(join(cwd, file), "");
  assert.deepEqual(listPromptFiles(cwd), [join(cwd, "a.md")]);
});

test("barrel generation refuses unbuilt runtime TypeScript before touching existing exports", (t) => {
  const cwd = fixture(t);
  const script = join(import.meta.dirname, "createBarrelFiles.ts");
  for (const file of ["index.ts", "index.js"]) writeFileSync(join(cwd, file), "export * from './Existing.js'\n");
  writeFileSync(join(cwd, "Contract.ts"), "export interface Options {}\nexport const Contract = () => 42");
  const result = spawnSync(process.execPath, [script, cwd], { cwd, encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Contract\.ts/);
  for (const file of ["index.ts", "index.js"]) {
    assert.equal(readFileSync(join(cwd, file), "utf8"), "export * from './Existing.js'\n");
  }
});

test("prompt discovery skips legacy first-suffix output without hiding original prompts", async (t) => {
  const { listPromptFiles } = await import("./lib/promptFiles.mjs");
  const cwd = fixture(t);
  const originals = ["topic.md.notes.md", "topic-enhanced.md.template.md", "guide-enhanced-info.md"];
  for (const name of [...originals, "topic-enhanced.md.notes.md", "topic-enhanced-enhanced.md.notes.md"]) {
    writeFileSync(join(cwd, name), "");
  }
  assert.deepEqual(listPromptFiles(cwd).sort(), originals.map((name) => join(cwd, name)).sort());
});

for (const [label, yaml, expected] of [
  ["indented PR trigger", "  name: indented\n  on:\n    pull_request:", 1],
  ["indented workflow with cancellation", "  on: pull_request\n  concurrency:\n    group: pr\n    cancel-in-progress: true", 0],
  ["anchored mapping", "on: &events\n  pull_request:", 1],
  ["nested flow mapping", "on: { workflow_dispatch: { inputs: { pull_request: { type: string } } } }", 0],
  ["immediate event after nested mapping", "on: { push: { branches: ['a,b'] }, pull_request: {} }", 1],
  ["nested job field", "name: test\njobs:\n  sample:\n    on: pull_request", 0],
]) {
  test(`observability lint recognizes ${label}`, (t) => {
    const { workflow, run } = workflowFixture(t);
    writeFileSync(workflow, `${yaml}\n`);
    const result = run();
    assert.equal(result.status, expected, result.stdout + result.stderr);
    if (expected) assert.match(result.stdout, /missing concurrency group/);
  });
}
