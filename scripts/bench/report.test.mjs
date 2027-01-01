import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./report.mjs', import.meta.url))
const row = { suite: 'rpc', name: 'getBalance', hz: 1000, meanMs: 1, p99Ms: 2, rme: 1, samples: 100 }

function aggregate(t, batches, baseline, packageName = '@tevm/fixture') {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-report-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	let entry = script
	if (baseline) {
		// Use a private repo root so the test never edits the checked-in baseline.
		mkdirSync(join(dir, 'scripts', 'bench'), { recursive: true })
		mkdirSync(join(dir, 'benchmarks'))
		entry = join(dir, 'scripts', 'bench', 'report.mjs')
		copyFileSync(script, entry)
		writeFileSync(join(dir, 'benchmarks', 'baseline.json'), JSON.stringify({ packages: [baseline] }))
	}
	const inputs = batches.map((benchmarks, index) => {
		const input = join(dir, `${index}-bench.json`)
		writeFileSync(input, JSON.stringify({ package: packageName, benchmarks }))
		return input
	})
	const result = spawnSync(process.execPath, [entry, ...inputs], {
		env: { ...process.env, TEVM_BENCH_REPORT_DIR: dir },
		encoding: 'utf8',
	})
	return { result, report: join(dir, 'report.json') }
}

test('valid package benchmarks reach the aggregate', (t) => {
	const { result, report } = aggregate(t, [[row]])
	assert.equal(result.status, 0, result.stderr)
	assert.equal(JSON.parse(readFileSync(report, 'utf8')).benchmarkCount, 1)
})

test('matches distinct benchmarks containing the separator to their own baselines', (t) => {
	const first = { ...row, suite: 'rpc::cache', name: 'getBalance' }
	const second = { ...row, suite: 'rpc', name: 'cache::getBalance' }
	const { result, report } = aggregate(t, [[first, second]], {
		package: '@tevm/fixture',
		benchmarks: [
			{ ...first, hz: 2000 },
			{ ...second, hz: 500 },
		],
	})
	assert.equal(result.status, 0, result.stderr)
	const { rows } = JSON.parse(readFileSync(report, 'utf8'))
	assert.deepEqual(
		rows.map((r) => [r.baselineHz, r.status]),
		[
			[2000, 'regression'],
			[500, 'improvement'],
		],
	)
})

for (const [reason, benchmarks] of [
	['missing benchmarks', undefined],
	['empty benchmarks', []],
	['null benchmark', [null]],
	['missing name', [{ ...row, name: undefined }]],
	['blank suite', [{ ...row, suite: ' ' }]],
	['missing mean', [{ ...row, meanMs: undefined }]],
	['invalid percentile', [{ ...row, p99Ms: '1' }]],
	['negative relative error', [{ ...row, rme: -1 }]],
	['invalid throughput', [{ ...row, hz: 0 }]],
	['duplicate benchmark', [row, row]],
]) {
	test(`rejects ${reason} before emitting a report`, (t) => {
		const { result, report } = aggregate(t, [benchmarks])
		assert.notEqual(result.status, 0)
		assert.match(result.stderr, /bench\.json/)
		assert.equal(existsSync(report), false)
		assert.equal(existsSync(report.replace('report.json', 'summary.md')), false)
		assert.equal(existsSync(report.replace('report.json', 'report.html')), false)
	})
}

test('rejects a missing package identity', (t) => {
	const { result, report } = aggregate(t, [[row]], undefined, null)
	assert.notEqual(result.status, 0)
	assert.match(result.stderr, /Missing package name in .*0-bench\.json/)
	assert.equal(existsSync(report), false)
})

test('rejects the same identity in two package artifacts', (t) => {
	const { result, report } = aggregate(t, [[row], [{ ...row, hz: 500 }]])
	assert.notEqual(result.status, 0)
	assert.match(result.stderr, /Duplicate benchmark @tevm\/fixture::rpc::getBalance in .*1-bench\.json/)
	assert.equal(existsSync(report), false)
})
