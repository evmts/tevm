#!/usr/bin/env node
/**
 * V8 / Node Microarchitecture Cache-Pressure, Branch-Prediction, Inline-Cache (IC)
 * & Real TEVM Hot-Path Regression Suite.
 *
 * Subcommands:
 *   run      [--iterations 15] [--warmup 3] [--json-out PATH] [--check-invariants]
 *   compare  <baseline.json> <candidate.json> [--max-regression-pct 8]
 *   generate [--seed 1337] [--count 12] [--out PATH]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Optional real TEVM hot-path probes loaded once at startup so runSuite() stays synchronous.
let probeFailure;
let tevmProbes = null;
try {
  const [{ extractJsonRpcFrames }, { parseRpcResponse }, { decodeHardhatConsoleLog }] = await Promise.all([
    import(new URL("../packages/server/src/internal/extractJsonRpcFrames.js", import.meta.url).href),
    import(new URL("../packages/node/src/parseRpcResponse.js", import.meta.url).href),
    import(new URL("../packages/utils/src/decodeHardhatConsoleLog.js", import.meta.url).href),
  ]);
  tevmProbes = { extractJsonRpcFrames, parseRpcResponse, decodeHardhatConsoleLog };
} catch (error) {
  // Running outside a built/installed TEVM checkout falls back to hardware calibration probes only.
  probeFailure = String(error);
}

function splitmix32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = Math.imul(a ^ (a >>> 16), 0x85ebca6b);
    t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
    return (t ^ (t >>> 16)) >>> 0;
  };
}

function buildPointerChaseRing(count, seed = 0x517cc1b7) {
  const ring = new Uint32Array(count);
  const perm = new Uint32Array(count);
  for (let i = 0; i < count; i++) perm[i] = i;
  const rng = splitmix32(seed ^ count);
  for (let i = count - 1; i > 0; i--) {
    const j = rng() % (i + 1);
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < count; i++) {
    ring[perm[i]] = perm[(i + 1) % count];
  }
  return ring;
}

function requirePositiveInt(name, value) {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
  return value;
}

function requireNonNegativeInt(name, value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
  }
  return value;
}

function measureCase(name, category, opsPerIter, warmup, iterations, fn) {
  requirePositiveInt("iterations", iterations);
  requireNonNegativeInt("warmup", warmup);
  requirePositiveInt("opsPerIter", opsPerIter);

  let sink = 0;
  for (let w = 0; w < warmup; w++) sink ^= fn();
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = process.hrtime.bigint();
    sink ^= fn();
    const dtNs = Math.max(1, Number(process.hrtime.bigint() - t0));
    samples.push(dtNs);
  }
  if (sink === 0xdeadbeef) process.stderr.write("");
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length / 2)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  const mean = samples.reduce((s, x) => s + x, 0) / samples.length;
  return {
    name,
    category,
    ops_per_iter: opsPerIter,
    iterations,
    p50_ns: p50,
    mean_ns: mean,
    p95_ns: p95,
    ns_per_op: p50 / opsPerIter,
    samples_ns: samples,
  };
}

export function runSuite({ iterations = 15, warmup = 3 } = {}) {
  requirePositiveInt("iterations", iterations);
  requireNonNegativeInt("warmup", warmup);
  if (probeFailure) console.warn(`TEVM hot-path probes unavailable: ${probeFailure}`);
  const benchmarks = [];

  // 1. Hardware L1d -> L2 -> L3 dependent pointer-chase ladder
  for (const [name, bytes] of [
    ["cache/pointer_chase_16kb", 16 * 1024],
    ["cache/pointer_chase_256kb", 256 * 1024],
    ["cache/pointer_chase_4mb", 4 * 1024 * 1024],
  ]) {
    const ring = buildPointerChaseRing(bytes / 4);
    const steps = 65_536;
    benchmarks.push(
      measureCase(name, "cache_ladder", steps, warmup, iterations, () => {
        let idx = 0;
        for (let i = 0; i < steps; i++) idx = ring[idx];
        return idx;
      })
    );
  }

  // 2. 32-byte EVM storage word table lookup (L1 -> L2 -> L3 working set)
  for (const [name, slots] of [
    ["cache/evm_word_table_l1_64", 64],
    ["cache/evm_word_table_l2_4096", 4096],
    ["cache/evm_word_table_l3_65536", 65536],
  ]) {
    const table = new BigUint64Array(slots * 4);
    const rng = splitmix32(0x1337 ^ slots);
    for (let i = 0; i < table.length; i++) table[i] = BigInt(rng());
    const mask = slots - 1;
    const ops = 32_768;
    benchmarks.push(
      measureCase(name, "cache_ladder", ops, warmup, iterations, () => {
        let acc = 1;
        for (let i = 0; i < ops; i++) {
          const slot = (acc ^ Math.imul(i, 0x9e3779b1)) & mask;
          acc = (acc + Number(table[slot * 4] & 0xffffn)) | 0;
        }
        return acc;
      })
    );
  }

  // 3. Predictable vs chaotic 50/50 branch prediction probe (RLP/header dispatch)
  for (const [name, chaotic] of [
    ["branch/header_tag_predictable", false],
    ["branch/header_tag_chaotic", true],
  ]) {
    const n = 65_536;
    const tags = new Uint8Array(n);
    const rng = splitmix32(0xfeedface);
    for (let i = 0; i < n; i++) {
      const high = chaotic ? (rng() & 1) === 1 : i < n / 2;
      tags[i] = high ? 0xc0 | (i & 0x1f) : 0x80 | (i & 0x1f);
    }
    benchmarks.push(
      measureCase(name, "branch_prediction", n, warmup, iterations, () => {
        let acc = 0;
        for (let i = 0; i < n; i++) {
          const t = tags[i];
          if (t >= 0xc0) {
            acc = (Math.imul(acc, 31) + (t - 0xc0) + 1) | 0;
          } else {
            acc = (acc ^ (Math.imul(t - 0x80, 17) + 3)) | 0;
          }
        }
        return acc;
      })
    );
  }

  // 4. V8 Inline-Cache (IC) Monomorphic vs Megamorphic RPC handler dispatch
  function extractGas(req) {
    return (req.gas + req.nonce + req.value) | 0;
  }
  const nIc = 65_536;
  const monoReqs = Array.from({ length: nIc }, (_, i) => ({ gas: 21000 + (i & 15), nonce: i & 7, value: 1 }));
  const megaShapes = [
    (i) => ({ gas: 21000 + (i & 15), nonce: i & 7, value: 1 }),
    (i) => ({ a: 1, gas: 21000 + (i & 15), nonce: i & 7, value: 1 }),
    (i) => ({ b: 2, c: 3, gas: 21000 + (i & 15), nonce: i & 7, value: 1 }),
    (i) => ({ nonce: i & 7, gas: 21000 + (i & 15), value: 1, d: 4 }),
    (i) => ({ value: 1, nonce: i & 7, gas: 21000 + (i & 15), e: 5 }),
    (i) => ({ f: 6, value: 1, gas: 21000 + (i & 15), nonce: i & 7 }),
    (i) => ({ g: 7, h: 8, nonce: i & 7, value: 1, gas: 21000 + (i & 15) }),
    (i) => ({ gas: 21000 + (i & 15), x: 9, y: 10, nonce: i & 7, value: 1 }),
    (i) => ({ z: 11, gas: 21000 + (i & 15), w: 12, nonce: i & 7, value: 1 }),
    (i) => ({ q: 13, r: 14, s: 15, gas: 21000 + (i & 15), nonce: i & 7, value: 1 }),
  ];
  const megaReqs = Array.from({ length: nIc }, (_, i) => megaShapes[i % megaShapes.length](i));

  benchmarks.push(
    measureCase("ic/rpc_request_monomorphic", "v8_ic", nIc, warmup, iterations, () => {
      let acc = 0;
      for (let i = 0; i < nIc; i++) acc = (acc + extractGas(monoReqs[i])) | 0;
      return acc;
    })
  );
  benchmarks.push(
    measureCase("ic/rpc_request_megamorphic", "v8_ic", nIc, warmup, iterations, () => {
      let acc = 0;
      for (let i = 0; i < nIc; i++) acc = (acc + extractGas(megaReqs[i])) | 0;
      return acc;
    })
  );

  // 5. Real TEVM runtime hot paths (IPC framing, JSON-RPC response parsing, Hardhat console.log decoding)
  if (tevmProbes) {
    const frameCount = 512;
    const singleFrame = '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"0x0000000000000000000000000000000000000001","data":"0xdeadbeef"},"latest"]}\n';
    const ipcPayload = singleFrame.repeat(frameCount);
    benchmarks.push(
      measureCase("tevm/extract_jsonrpc_frames", "tevm_hotpath", frameCount, warmup, iterations, () => {
        const [frames] = tevmProbes.extractJsonRpcFrames(ipcPayload);
        return frames.length;
      })
    );

    const parseOps = 4_096;
    const sampleRpcResponses = Array.from(
      { length: 16 },
      (_, idx) => `{"jsonrpc":"2.0","id":${idx + 1},"result":"0x${(idx + 1).toString(16).padStart(64, "0")}"}`
    );
    benchmarks.push(
      measureCase("tevm/parse_rpc_response", "tevm_hotpath", parseOps, warmup, iterations, () => {
        let acc = 0;
        for (let i = 0; i < parseOps; i++) {
          const slot = i & 15;
          const res = tevmProbes.parseRpcResponse(sampleRpcResponses[slot], slot + 1);
          acc = (acc + String(res).length) | 0;
        }
        return acc;
      })
    );

    const logOps = 1_024;
    // console.log(uint256) selector = 0xf5b1bba9, argument = 42
    const sampleConsoleHex = `0xf5b1bba9${(42).toString(16).padStart(64, "0")}`;
    benchmarks.push(
      measureCase("tevm/decode_hardhat_console_log", "tevm_hotpath", logOps, warmup, iterations, () => {
        let acc = 0;
        for (let i = 0; i < logOps; i++) {
          const msg = tevmProbes.decodeHardhatConsoleLog(sampleConsoleHex);
          acc = (acc + (msg ? msg.length : 0)) | 0;
        }
        return acc;
      })
    );
  }

  const byName = new Map(benchmarks.map((b) => [b.name, b]));
  const pairSpecs = [
    ["knee/pointer_chase_4mb_vs_16kb", "cache_knee", "cache/pointer_chase_16kb", "cache/pointer_chase_4mb"],
    ["knee/evm_word_table_l3_vs_l1", "cache_knee", "cache/evm_word_table_l1_64", "cache/evm_word_table_l3_65536"],
    ["penalty/header_tag_branch", "branch_penalty", "branch/header_tag_predictable", "branch/header_tag_chaotic"],
    ["penalty/v8_ic_megamorphic", "v8_ic_penalty", "ic/rpc_request_monomorphic", "ic/rpc_request_megamorphic"],
  ];
  const derived_pairs = [];
  for (const [name, kind, baseName, stressName] of pairSpecs) {
    const b = byName.get(baseName);
    const s = byName.get(stressName);
    if (!b || !s) continue;
    derived_pairs.push({
      name,
      kind,
      baseline_case: baseName,
      stress_case: stressName,
      ratio: b.ns_per_op > 0 ? s.ns_per_op / b.ns_per_op : 0,
      penalty_ns_per_op: s.ns_per_op - b.ns_per_op,
    });
  }

  return {
    schema: "tevm-microarch.v1",
    arch: process.arch,
    os: process.platform,
    node_version: process.version,
    cpu_model: os.cpus()[0]?.model || "unknown",
    derived_pairs,
    benchmarks,
  };
}

function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

export function mannWhitneyUPValue(xs, ys) {
  const n1 = xs.length;
  const n2 = ys.length;
  if (n1 === 0 || n2 === 0) return 1.0;
  const combined = [...xs.map((v) => ({ v, g: 0 })), ...ys.map((v) => ({ v, g: 1 }))].sort((a, b) => a.v - b.v);
  const n = n1 + n2;
  let rankSumX = 0;
  let tieTerm = 0;
  for (let i = 0; i < n; ) {
    let j = i + 1;
    while (j < n && combined[j].v === combined[i].v) j += 1;
    const cnt = j - i;
    const avgRank = 0.5 * (i + 1 + j);
    let xCount = 0;
    for (let k = i; k < j; k++) if (combined[k].g === 0) xCount += 1;
    rankSumX += xCount * avgRank;
    if (cnt > 1) tieTerm += cnt * (cnt * cnt - 1);
    i = j;
  }
  const u1 = rankSumX - (n1 * (n1 + 1)) / 2;
  const meanU = (n1 * n2) / 2;
  const varU = ((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1) || 1));
  if (varU <= 0) return 1.0;
  const z = (Math.abs(u1 - meanU) - 0.5) / Math.sqrt(varU);
  return Math.min(1.0, Math.max(0.0, erfc(z / Math.SQRT2)));
}

export function bootstrapMedianCiPct(base, cand, resamples = 1000) {
  if (!Array.isArray(base) || !Array.isArray(cand) || base.length === 0 || cand.length === 0) {
    return [0, 0];
  }
  const rng = splitmix32(0x12345678);
  const med = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const diffs = [];
  for (let r = 0; r < resamples; r++) {
    const bs = Array.from({ length: base.length }, () => base[rng() % base.length]);
    const cs = Array.from({ length: cand.length }, () => cand[rng() % cand.length]);
    const bm = med(bs);
    const cm = med(cs);
    diffs.push(bm > 0 ? ((cm - bm) / bm) * 100 : 0);
  }
  diffs.sort((a, b) => a - b);
  return [diffs[Math.floor(resamples * 0.025)], diffs[Math.floor(resamples * 0.975)]];
}

function normalizedMetric(entry) {
  const ops = Number.isFinite(entry.ops_per_iter) && entry.ops_per_iter > 0 ? entry.ops_per_iter : 1;
  const p50PerOp = Number.isFinite(entry.ns_per_op) && entry.ns_per_op > 0 ? entry.ns_per_op : entry.p50_ns / ops;
  const rawSamples = Array.isArray(entry.samples_ns) && entry.samples_ns.length > 0 ? entry.samples_ns : [entry.p50_ns];
  const samplesPerOp = rawSamples.map((ns) => ns / ops);
  return { p50PerOp, samplesPerOp };
}

export function compareReports(base, cand, { maxRegressionPct = 8.0, alpha = 0.05 } = {}) {
  const baseMap = new Map((base.benchmarks || []).map((b) => [b.name, b]));
  const missing = new Set(baseMap.keys());
  const regressions = [];
  const rows = [];
  for (const c of cand.benchmarks || []) {
    const b = baseMap.get(c.name);
    if (!b) continue;
    missing.delete(c.name);
    const baseMetric = normalizedMetric(b);
    const candMetric = normalizedMetric(c);
    const deltaPct =
      baseMetric.p50PerOp > 0 ? ((candMetric.p50PerOp - baseMetric.p50PerOp) / baseMetric.p50PerOp) * 100 : 0;
    const pValue = mannWhitneyUPValue(baseMetric.samplesPerOp, candMetric.samplesPerOp);
    const [ciLow, ciHigh] = bootstrapMedianCiPct(baseMetric.samplesPerOp, candMetric.samplesPerOp, 600);
    const confirmed = deltaPct > maxRegressionPct && pValue < alpha && ciLow > 0;
    if (confirmed) {
      regressions.push(
        `${c.name}: +${deltaPct.toFixed(1)}% (p=${pValue.toFixed(4)}, 95% CI [${ciLow.toFixed(1)}%, ${ciHigh.toFixed(1)}%])`
      );
    }
    rows.push({ name: c.name, deltaPct, pValue, ciLow, ciHigh, confirmed });
  }
  return { rows, regressions, missing: [...missing] };
}

export function generateProceduralWorkloads({ seed = 1337, count = 12 } = {}) {
  requireNonNegativeInt("seed", seed);
  requirePositiveInt("count", count);
  const families = [
    "rpc-batch-mixed",
    "hex-calldata-storm",
    "storage-zipf-hot",
    "abi-tuple-nested",
    "trace-opcode-burst",
    "ic-shape-polymorphic",
  ];
  const rng = splitmix32(seed);
  const workloads = [];
  for (let i = 0; i < count; i++) {
    const family = families[i % families.length];
    const bytes = new Uint8Array(64);
    for (let k = 0; k < bytes.length; k++) bytes[k] = rng() & 0xff;
    workloads.push({
      id: `${family}-${String(i).padStart(2, "0")}`,
      family,
      seed,
      index: i,
      calldata: "0x" + Buffer.from(bytes).toString("hex"),
      slot_hint: "0x" + (rng() % 1024).toString(16).padStart(64, "0"),
    });
  }
  return { schema: "tevm-bench-gen.v1", seed, count, families, workloads };
}

function parseFlagInt(argv, idx, flagName, { min = 0 } = {}) {
  const raw = argv[idx + 1];
  if (raw === undefined || !/^-?\d+$/.test(raw)) {
    throw new RangeError(`${flagName} requires an integer value`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${flagName} must be an integer >= ${min}, got ${raw}`);
  }
  return value;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] || "run";
  if (cmd === "run") {
    let iterations = 15;
    let warmup = 3;
    let jsonOut = null;
    let checkInvariants = false;
    for (let i = 3; i < process.argv.length; i++) {
      const a = process.argv[i];
      if (a === "--iterations") {
        iterations = parseFlagInt(process.argv, i, "--iterations", { min: 1 });
        i += 1;
      } else if (a === "--warmup") {
        warmup = parseFlagInt(process.argv, i, "--warmup", { min: 0 });
        i += 1;
      } else if (a === "--json-out") {
        jsonOut = process.argv[++i];
        if (!jsonOut) throw new RangeError("--json-out requires a file path");
      } else if (a === "--check-invariants") {
        checkInvariants = true;
      }
    }
    const report = runSuite({ iterations, warmup });
    console.log(`\n=== TEVM JS/V8 Microarchitecture Suite (${report.arch}-${report.os}, ${report.node_version}) ===`);
    for (const b of report.benchmarks) {
      console.log(
        `  ${b.name.padEnd(34)} p50=${(b.p50_ns / 1000).toFixed(1).padStart(8)} us  ns/op=${b.ns_per_op.toFixed(2)}`
      );
    }
    console.log("\n=== Cache Knees, Branch & V8 IC Penalties ===");
    for (const dp of report.derived_pairs) {
      const sign = dp.penalty_ns_per_op >= 0 ? "+" : "";
      console.log(
        `  ${dp.name.padEnd(34)} [${dp.kind.padEnd(14)}] ratio=${dp.ratio.toFixed(2)}x  delta=${sign}${dp.penalty_ns_per_op.toFixed(2)} ns/op`
      );
    }
    if (jsonOut) {
      fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
      fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2) + "\n");
    }
    if (checkInvariants) {
      const chase = report.derived_pairs.find((p) => p.name === "knee/pointer_chase_4mb_vs_16kb");
      if (chase && chase.ratio <= 1.0) {
        console.error("invariant failed: 4MB pointer chase not slower than 16KB");
        process.exit(1);
      }
    }
  } else if (cmd === "compare") {
    if (!process.argv[3] || !process.argv[4]) {
      throw new RangeError("Usage: microarch-bench.mjs compare <baseline.json> <candidate.json> [--max-regression-pct N]");
    }
    const base = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
    const cand = JSON.parse(fs.readFileSync(process.argv[4], "utf8"));
    const maxPctIdx = process.argv.indexOf("--max-regression-pct");
    const maxRegressionPct = maxPctIdx >= 0 ? Number(process.argv[maxPctIdx + 1]) : 8.0;
    if (!Number.isFinite(maxRegressionPct) || maxRegressionPct < 0) {
      throw new RangeError("--max-regression-pct must be a finite non-negative number");
    }
    const res = compareReports(base, cand, { maxRegressionPct });
    for (const r of res.rows) {
      console.log(`${r.confirmed ? "REGR" : "OK  "} ${r.name.padEnd(34)} delta=${r.deltaPct.toFixed(1)}% p=${r.pValue.toFixed(4)}`);
    }
    for (const name of res.missing) console.log(`MISS ${name} is absent from the candidate`);
    if (res.regressions.length > 0 || res.missing.length > 0) process.exitCode = 1;
  } else if (cmd === "generate") {
    const seedIdx = process.argv.indexOf("--seed");
    const countIdx = process.argv.indexOf("--count");
    const outIdx = process.argv.indexOf("--out");
    const suite = generateProceduralWorkloads({
      seed: seedIdx >= 0 ? parseFlagInt(process.argv, seedIdx, "--seed", { min: 0 }) : 1337,
      count: countIdx >= 0 ? parseFlagInt(process.argv, countIdx, "--count", { min: 1 }) : 12,
    });
    const text = JSON.stringify(suite, null, 2) + "\n";
    if (outIdx >= 0) {
      const out = process.argv[outIdx + 1];
      if (!out) throw new RangeError("--out requires a file path");
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, text);
    } else {
      process.stdout.write(text);
    }
  } else {
    throw new RangeError(`Unknown subcommand: ${cmd}`);
  }
}
