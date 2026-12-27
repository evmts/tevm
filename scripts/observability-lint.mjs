#!/usr/bin/env node
/**
 * TEVM Agent-DevX & Observability Linter.
 *
 * Enforces deterministic repo-wide DevX & observability gates:
 *   1. microarch_and_env      — scripts/microarch-bench.mjs and scripts/agent-env.sh present.
 *   2. smithers_cache_hygiene — all PACKAGE.ts files avoid volatile Date.now()/Math.random() cache busters.
 *   3. workflow_hygiene       — preserved hand-written PR workflows set concurrency with cancel-in-progress.
 *   4. docs_command_drift     — scripts/* and evals/* referenced in AGENTS.md/CONTRIBUTING.md/README.md exist.
 *   5. eval_suite_integrity   — evals/suite.jsonl validates cleanly via evals/validate-suite.mjs.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set(["node_modules", "vendor", ".jj", ".git", "dist", "artifacts", ".nx", "coverage"]);
const checks = [];
const add = (name, failures) => checks.push({ name, failures });

function collectPackageTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectPackageTs(full, out);
    else if (entry.name === "PACKAGE.ts") out.push(path.relative(ROOT, full));
  }
  return out;
}

// 1. Microarch + env bootstrap
{
  const failures = [];
  for (const rel of ["scripts/agent-env.sh", "scripts/microarch-bench.mjs"]) {
    if (!fs.existsSync(path.join(ROOT, rel))) failures.push(`missing ${rel}`);
  }
  add("microarch_and_env", failures);
}

// 2. Smithers cache hygiene across ALL PACKAGE.ts files
{
  const failures = [];
  for (const rel of collectPackageTs(ROOT).sort()) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    if (src.includes("Date.now()") || src.includes("Math.random()")) {
      failures.push(`${rel}: contains volatile Date.now()/Math.random() cache buster`);
    }
  }
  add("smithers_cache_hygiene", failures);
}

// Keep the bootstrap check independent of installed dependencies. Normalize
// a uniformly indented root mapping before checking its fields.
function workflowRoot(content) {
  const lines = content.split(/\r?\n/);
  const root = lines.find((line) => !/^\s*(?:#|$|---\s*$|%)/.test(line));
  const indent = root?.search(/\S/) ?? 0;
  return lines.map((line) => line.slice(0, indent).trim() ? line : line.slice(indent)).join("\n");
}

// Split the immediate flow entries without treating commas, braces or
// event names in quoted strings or nested filters as new triggers.
function flowHasPR(flow) {
  let depth = 0;
  let quote = "";
  let start = 1;
  for (let i = 1; i < flow.length; i++) {
    const char = flow[i];
    if (quote) {
      if (quote === '"' && char === "\\") i++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "{" || char === "[") depth++;
    else if (depth && (char === "}" || char === "]")) depth--;
    else if (!depth && (char === "," || char === "}" || char === "]")) {
      const entry = flow.slice(start, i).trim();
      const key = flow[0] === "{" ? entry.split(":", 1)[0].trim() : entry;
      if (/^(["']?)pull_request(?:_target)?\1$/.test(key)) return true;
      if (char !== ",") break;
      start = i + 1;
    }
  }
  return false;
}

// Inspect only the workflow's top-level "on" field. Job names and event filters can also contain pull_request.
function hasPullRequestTrigger(content) {
  const lines = content.split(/\r?\n/).map((line) => line.replace(/(^|\s)#.*$/, "").trimEnd());
  const header = /^(?:on|'on'|"on")\s*:\s*/;
  const start = lines.findIndex((line) => header.test(line));
  if (start < 0) return false;
  const value = lines[start].replace(header, "").replace(/^&[^\s,{}[\]]+\s*/, "");
  const children = [];
  for (const line of lines.slice(start + 1)) {
    if (!line) continue;
    if (!/^(?:\s|-\s)/.test(line)) break;
    children.push(line);
  }
  const flow = [value, ...children].join(" ").trimStart();
  if (flow.startsWith("[") || flow.startsWith("{")) return flowHasPR(flow);
  const event = /^(?:-\s+)?["']?pull_request(?:_target)?["']?\s*(?::|$)/;
  if (value) return event.test(value);
  const indent = children[0]?.search(/\S/);
  return children.some((line) => line.search(/\S/) === indent && event.test(line.trimStart()));
}

// 3. Hand-written PR workflow hygiene (never touch .github/PACKAGE.ts generated workflows)
{
  const failures = [];
  const wfDir = path.join(ROOT, ".github/workflows");
  if (fs.existsSync(wfDir)) {
    for (const f of fs.readdirSync(wfDir).sort()) {
      if (!f.startsWith("claude") && !f.startsWith("factory-")) continue;
      if (!f.endsWith(".yml") && !f.endsWith(".yaml")) continue;
      const content = workflowRoot(fs.readFileSync(path.join(wfDir, f), "utf8"));
      if (hasPullRequestTrigger(content)) {
        const concMatch = /^concurrency:\s*\n((?:[ \t]+.*\n?)*)/m.exec(content);
        if (!concMatch) {
          failures.push(`.github/workflows/${f}: hand-written PR workflow missing concurrency group`);
        } else if (!/^\s+cancel-in-progress:\s*(?:true|\$\{\{)/m.test(concMatch[1])) {
          failures.push(`.github/workflows/${f}: hand-written PR workflow concurrency missing cancel-in-progress`);
        }
      }
    }
  }
  add("workflow_hygiene", failures);
}

// 4. Docs command drift across AGENTS.md, CONTRIBUTING.md, and README.md
{
  const failures = [];
  for (const docName of ["AGENTS.md", "CONTRIBUTING.md", "README.md"]) {
    const docPath = path.join(ROOT, docName);
    if (!fs.existsSync(docPath)) continue;
    const text = fs.readFileSync(docPath, "utf8");
    const refs = new Set();
    for (const m of text.matchAll(/(?<![\w./@:-])(?:\.\/)?((?:[\w-][\w.-]*\/)*(?:scripts|evals)\/[\w./-]+\.(?:sh|mjs|ts|py|js))\b/g)) {
      refs.add(m[1]);
    }
    for (const rel of refs) {
      if (!fs.existsSync(path.join(ROOT, rel))) failures.push(`${docName} references missing file: ${rel}`);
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
