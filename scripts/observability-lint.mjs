#!/usr/bin/env node
/**
 * TEVM Agent-DevX & Observability Linter.
 *
 * Enforces deterministic repo-wide DevX & observability gates:
 *   1. microarch_and_env      — scripts/microarch-bench.mjs and scripts/agent-env.sh present.
 *   2. smithers_cache_hygiene — PACKAGE.ts files avoid volatile Date.now()/Math.random() cache busters.
 *   3. workflow_hygiene       — preserved hand-written PR workflows set concurrency cancel-in-progress.
 *   4. docs_command_drift     — scripts/* and evals/* referenced in AGENTS.md actually exist.
 *   5. eval_suite_integrity   — evals/suite.jsonl validates cleanly via evals/validate-suite.mjs.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const checks = [];
const add = (name, failures) => checks.push({ name, failures });

// 1. Microarch + env bootstrap
{
  const failures = [];
  for (const rel of ["scripts/agent-env.sh", "scripts/microarch-bench.mjs"]) {
    if (!fs.existsSync(path.join(ROOT, rel))) failures.push(`missing ${rel}`);
  }
  add("microarch_and_env", failures);
}

// 2. Smithers cache hygiene on top-level & factory PACKAGE.ts
{
  const failures = [];
  for (const rel of ["PACKAGE.ts", "factory/PACKAGE.ts", "evals/PACKAGE.ts"]) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, "utf8");
    if (src.includes("Date.now()") || src.includes("Math.random()")) {
      failures.push(`${rel}: contains volatile Date.now()/Math.random() cache buster`);
    }
  }
  add("smithers_cache_hygiene", failures);
}

// 3. Hand-written PR workflow hygiene (never touch .github/PACKAGE.ts generated workflows)
{
  const failures = [];
  const wfDir = path.join(ROOT, ".github/workflows");
  if (fs.existsSync(wfDir)) {
    for (const f of fs.readdirSync(wfDir).sort()) {
      if (!f.startsWith("claude") && !f.startsWith("factory-")) continue;
      if (!f.endsWith(".yml") && !f.endsWith(".yaml")) continue;
      const content = fs.readFileSync(path.join(wfDir, f), "utf8");
      if (/pull_request(?:_target)?:/m.test(content) && !/^concurrency:/m.test(content)) {
        failures.push(`.github/workflows/${f}: hand-written PR workflow missing concurrency group`);
      }
    }
  }
  add("workflow_hygiene", failures);
}

// 4. AGENTS.md command drift
{
  const failures = [];
  const agentsPath = path.join(ROOT, "AGENTS.md");
  if (fs.existsSync(agentsPath)) {
    const text = fs.readFileSync(agentsPath, "utf8");
    const refs = new Set();
    for (const m of text.matchAll(/\b((?:scripts|evals)\/[A-Za-z0-9_.\-\/]+\.(?:sh|mjs|ts|py|js))\b/g)) {
      refs.add(m[1]);
    }
    for (const rel of refs) {
      if (!fs.existsSync(path.join(ROOT, rel))) failures.push(`AGENTS.md references missing file: ${rel}`);
    }
  }
  add("docs_command_drift", failures);
}

// 5. Evals suite integrity
{
  const failures = [];
  const res = spawnSync(process.execPath, ["evals/validate-suite.mjs"], { cwd: ROOT, encoding: "utf8" });
  if (res.status !== 0) failures.push(`evals/validate-suite.mjs failed: ${(res.stderr || res.stdout).trim()}`);
  add("eval_suite_integrity", failures);
}

let failed = 0;
for (const c of checks) {
  if (c.failures.length === 0) {
    console.log(`  [PASS] ${c.name}`);
  } else {
    failed += 1;
    console.log(`  [FAIL (${c.failures.length})] ${c.name}`);
    for (const f of c.failures) console.log(`      - ${f}`);
  }
}
if (failed > 0) process.exit(1);
console.log("observability-lint: all TEVM observability & DevX gates passed");
