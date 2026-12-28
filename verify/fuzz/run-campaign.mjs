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
import { mkdtempSync, readFileSync, existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(import.meta.dirname, '../..')

/** Run one stage, echo its output, and return it. A non-zero exit ends the campaign. */
const createStage =
	(spawn, summary) =>
	(name, seed, command, commandArgs, env, cwd = root) => {
		const started = Date.now()
		const run = spawn(command, commandArgs, {
			cwd,
			env: { ...process.env, ...env },
			encoding: 'utf8',
			maxBuffer: 1 << 28,
		})
		const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
		if (run.status !== 0) {
			process.stdout.write(output)
			const prefix = cwd === root ? '' : 'cd packages/node && '
			// The report directory is about to be removed. Replay to stdout.
			const args = name === 'adversarial' ? commandArgs.slice(0, -2) : commandArgs
			const assignments = Object.entries(env).map(([key, value]) => `${key}=${value}`)
			const replay = [...assignments, command, ...args].join(' ')
			const reason = run.error?.message ?? run.signal ?? `exit ${run.status}`
			throw Object.assign(new Error(`FAIL ${name} seed ${seed} (${reason})\nreplay with: ${prefix}${replay}`), {
				exitCode: run.status ?? 1,
			})
		}
		summary.stages++
		console.log(`ok ${name} seed ${seed} (${((Date.now() - started) / 1000).toFixed(1)}s)`)
		return output
	}
const count = (output, pattern) => Number(pattern.exec(output)?.[1] ?? 0)

const runSeed = (stage, summary, seed, baseSeed, statefulRuns, leanBuilt) => {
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
		baseSeed,
		'pnpm',
		['exec', 'vitest', 'run', 'src/statefulDifferential.fuzz.spec.ts'],
		{ FUZZ_SEED: String(baseSeed), FUZZ_RUNS: String(statefulRuns) },
		join(root, 'packages/node'),
	)
	summary.vectors.statefulSequences += statefulRuns
}

/** Run the deterministic campaign, returning its coverage and replay seeds. */
export const runCampaign = (args, spawn = spawnSync) => {
	const option = (name, fallback) => {
		const index = args.indexOf(`--${name}`)
		return index === -1 ? fallback : args[index + 1]
	}
	const seeds = String(option('seeds', process.env.TEVM_CAMPAIGN_SEEDS ?? '1,2,3,4'))
		.split(',')
		.map(Number)
	const statefulRuns = Number(option('stateful-runs', process.env.TEVM_CAMPAIGN_STATEFUL_RUNS ?? 128))
	const adversarialIterations = String(option('adversarial-iterations', process.env.TEVM_ADVERSARIAL_ITERATIONS ?? 600))
	const jsonFile = option('json', undefined)

	// The stateful generator truncates seeds to uint32 and increments by one per run.
	if (
		!Number.isInteger(statefulRuns) ||
		statefulRuns < 1 ||
		statefulRuns > 2 ** 32 ||
		seeds.some((seed) => !Number.isSafeInteger(seed))
	) {
		throw new RangeError('Invalid stateful seed range')
	}
	const statefulSeeds = seeds.map((seed) => (Math.imul(seed - 1, statefulRuns) + 1) >>> 0)
	const sorted = [...statefulSeeds].sort((a, b) => a - b)
	sorted.push(sorted[0] + 2 ** 32)
	if (sorted.some((start, i) => i > 0 && start - sorted[i - 1] < statefulRuns)) {
		throw new RangeError('Overlapping stateful seed ranges')
	}
	const summary = {
		statefulRuns,
		statefulSeeds,
		seeds,
		stages: 0,
		vectors: { poller: 0, transition: 0, host: 0, engineTraces: 0, statefulSequences: 0, adversarial: 0 },
		total: 0,
	}

	const stage = createStage(spawn, summary)
	for (const [index, seed] of seeds.entries()) {
		runSeed(stage, summary, seed, statefulSeeds[index], statefulRuns, index > 0)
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
	return summary
}

if (
	process.argv[1] &&
	existsSync(process.argv[1]) &&
	realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
	try {
		runCampaign(process.argv.slice(2))
	} catch (error) {
		console.error(error.message)
		process.exitCode = error.exitCode ?? 1
	}
}
