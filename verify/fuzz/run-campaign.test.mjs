import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { runCampaign } from './run-campaign.mjs'

test('the campaign entry point validates arguments without import.meta.main', () => {
	const entry = join(import.meta.dirname, 'run-campaign.mjs')
	for (const args of [[], ['--input-type=module', '--eval', 'await import(process.argv[1])']]) {
		const result = spawnSync(process.execPath, [...args, entry, '--stateful-runs', '0'], { encoding: 'utf8', env: {} })
		assert.equal(result.status, 1)
		assert.match(result.stderr, /Invalid stateful seed range/)
	}
})

for (const seeds of ['1,2', '1,2,3,4,5,6,7,8']) {
	test(`stateful ranges for ${seeds} cover distinct 32-bit seeds and replay independently`, () => {
		const ranges = []
		const simulate = (command, args, { env }) => {
			if (command === 'pnpm') ranges.push([Number(env.FUZZ_SEED), Number(env.FUZZ_RUNS)])
			if (args.includes('--json')) writeFileSync(args.at(-1), '{"vectors":1}')
			return { status: 0, stdout: 'poller steps: 1' }
		}
		const summary = runCampaign(['--seeds', seeds], simulate)
		const effective = ranges.flatMap(([first, runs]) => Array.from({ length: runs }, (_, i) => (first + i) >>> 0))
		assert.equal(new Set(effective).size, seeds.split(',').length * 128)
		assert.deepEqual(
			summary.statefulSeeds,
			ranges.map(([first]) => first),
		)
		assert.equal(summary.vectors.statefulSequences, effective.length)
		const replay = runCampaign(['--seeds', seeds.split(',').at(-1)], simulate)
		assert.equal(replay.statefulSeeds[0], summary.statefulSeeds.at(-1))
	})
}

test('overlapping or empty 32-bit seed ranges fail before launching a stage', () => {
	for (const args of [
		['--seeds', '1,1'],
		['--seeds', '1,33554433'],
		['--stateful-runs', '0'],
	]) {
		assert.throws(() => runCampaign(args, () => assert.fail('unexpected workload')), /range/i)
	}
})

for (const failure of [{ status: 17 }, { status: null, signal: 'SIGTERM' }]) {
	test(`a final stage failure cleans scratch and retains ${failure.signal ?? failure.status}`, () => {
		let scratch
		assert.throws(
			() =>
				runCampaign(['--seeds', '1'], (_, args) => {
					if (!args.includes('--json')) return { status: 0, stdout: 'poller steps: 1' }
					scratch = dirname(args.at(-1))
					assert.ok(existsSync(scratch))
					return failure
				}),
			(error) => {
				assert.equal(error.exitCode, failure.status ?? 1)
				assert.match(error.message, new RegExp(String(failure.signal ?? failure.status)))
				assert.doesNotMatch(error.message, /--json/)
				return true
			},
		)
		assert.equal(existsSync(scratch), false)
	})
}

test('a seed without poller evidence fails the campaign', () => {
	assert.throws(
		() => runCampaign(['--seeds', '1'], () => ({ status: 0, stdout: '' })),
		/Missing poller evidence for seed 1/,
	)
})

test('stateful replay enters the package and includes the effective range', () => {
	assert.throws(
		() =>
			runCampaign(['--seeds', '2', '--stateful-runs', '10'], (command, _, { cwd }) => {
				if (command !== 'pnpm') return { status: 0, stdout: 'poller steps: 1' }
				assert.equal(cwd, join(import.meta.dirname, '../../packages/node'))
				return { status: 5 }
			}),
		/cd packages\/node && FUZZ_SEED=11 FUZZ_RUNS=10 pnpm exec vitest run src\/statefulDifferential.fuzz.spec.ts/,
	)
})
