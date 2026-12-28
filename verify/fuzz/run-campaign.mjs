#!/usr/bin/env node
// Multi-seed stateful differential and adversarial fuzz campaign.
//
// For every seed it runs, in order:
//
//   poller       subscription replacement and failed fetches across backend awaits
//   transition   Lean oracle vs live JavaScript: poller, response classification, storage rollback
//   host         Lean oracle vs live JavaScript: stream framing, console.log, semver rules
//   engine       Lean oracle vs createZevmEngine: lifecycle and snapshot/revert traces
//   stateful     native engine vs async backend bridge vs a JavaScript reference model
//
// and then one adversarial JSON-RPC and state run over all seeds. Any disagreement fails the
// campaign and prints the seed that reproduces it.
//
// Usage: node verify/fuzz/run-campaign.mjs [--seeds 1,2,3,4] [--stateful-runs N]
//          [--adversarial-iterations N] [--json FILE]
// Requires the Lean toolchain, built workspace packages, and the native addon.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const args = process.argv.slice(2)
const option = (name, fallback) => {
	const index = args.indexOf(`--${name}`)
	return index === -1 ? fallback : args[index + 1]
}
const seeds = String(option('seeds', process.env.TEVM_CAMPAIGN_SEEDS ?? '1,2,3,4'))
	.split(',')
	.map(Number)
const statefulRuns = String(option('stateful-runs', process.env.TEVM_CAMPAIGN_STATEFUL_RUNS ?? 128))
const adversarialIterations = String(option('adversarial-iterations', process.env.TEVM_ADVERSARIAL_ITERATIONS ?? 600))
const jsonFile = option('json', undefined)

const summary = {
	seeds,
	stages: 0,
	vectors: { poller: 0, transition: 0, host: 0, engineTraces: 0, statefulSequences: 0, adversarial: 0 },
	total: 0,
}

/** Run one stage, echo its output, and return it. A non-zero exit ends the campaign. */
const stage = (name, seed, command, commandArgs, env, cwd = root) => {
	const started = Date.now()
	const run = spawnSync(command, commandArgs, {
		cwd,
		env: { ...process.env, ...env },
		encoding: 'utf8',
		maxBuffer: 1 << 28,
	})
	const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
	if (run.status !== 0) {
		process.stdout.write(output)
		console.error(
			`FAIL ${name} seed ${seed} (exit ${run.status}); replay with: ${Object.entries(env)
				.map(([k, v]) => `${k}=${v}`)
				.join(' ')} ${command} ${commandArgs.join(' ')}`,
		)
		process.exit(run.status ?? 1)
	}
	summary.stages++
	console.log(`ok ${name} seed ${seed} (${((Date.now() - started) / 1000).toFixed(1)}s)`)
	return output
}
const count = (output, pattern) => Number(pattern.exec(output)?.[1] ?? 0)

let leanBuilt = false
for (const seed of seeds) {
	const poller = stage('poller', seed, process.execPath, ['--test', 'verify/fuzz/block-poller.test.mjs'], {
		FUZZ_SEED: String(seed),
	})
	const polls = count(poller, /poller steps: (\d+)/)
	if (!polls) throw new Error(`Missing poller evidence for seed ${seed}`)
	summary.vectors.poller += polls
	// The first seed builds each oracle; later seeds reuse the binaries.
	const lean = leanBuilt ? { LEAN_SKIP_BUILD: '1' } : {}
	const transition = stage(
		'transition',
		seed,
		process.execPath,
		['--test', 'specs/lean/transition/diff-fuzz.test.mjs'],
		{ TRANSITION_SPEC_SEED: String(seed), ...lean },
	)
	summary.vectors.transition += count(transition, /differential cases: (\d+)/)
	const host = stage('host', seed, process.execPath, ['--test', 'specs/lean/host/diff-fuzz.test.mjs'], {
		HOST_SPEC_SEED: String(seed),
		...lean,
	})
	summary.vectors.host += count(host, /differential cases: (\d+)/)
	const traces = 320
	stage('engine', seed, process.execPath, ['--test', 'specs/lean/engine/diff-fuzz.test.mjs'], {
		FUZZ_SEED: String(seed),
		FUZZ_TRACES: String(traces),
		...lean,
	})
	summary.vectors.engineTraces += traces
	stage(
		'stateful',
		seed,
		'pnpm',
		['exec', 'vitest', 'run', 'src/statefulDifferential.fuzz.spec.ts'],
		{ FUZZ_SEED: String(seed), FUZZ_RUNS: statefulRuns },
		join(root, 'packages/node'),
	)
	summary.vectors.statefulSequences += Number(statefulRuns)
	leanBuilt = true
}

const scratch = mkdtempSync(join(tmpdir(), 'tevm-campaign-'))
try {
	const report = join(scratch, 'adversarial.json')
	stage(
		'adversarial',
		seeds.join(','),
		process.execPath,
		[
			'verify/fuzz/adversarial-rpc.fuzz.mjs',
			'--seeds',
			seeds.join(','),
			'--iterations',
			adversarialIterations,
			'--json',
			report,
		],
		{},
	)
	summary.adversarial = JSON.parse(readFileSync(report, 'utf8'))
	summary.vectors.adversarial = summary.adversarial.vectors
} finally {
	rmSync(scratch, { recursive: true, force: true })
}

summary.total = Object.values(summary.vectors).reduce((sum, value) => sum + value, 0)
if (jsonFile) writeFileSync(jsonFile, `${JSON.stringify(summary, null, 2)}\n`)
console.log(
	`fuzz campaign: ${seeds.length} seeds, ${summary.stages} stages, ${summary.total} vectors ${JSON.stringify(summary.vectors)}, 0 failures`,
)
