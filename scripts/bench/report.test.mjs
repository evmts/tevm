import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./report.mjs', import.meta.url))
const row = { suite: 'rpc', name: 'getBalance', hz: 1000, meanMs: 1, p99Ms: 2, rme: 1, samples: 100 }

function aggregate(t, ...batches) {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-report-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const inputs = batches.map((benchmarks, index) => {
		const input = join(dir, `${index}-bench.json`)
		writeFileSync(input, JSON.stringify({ package: '@tevm/fixture', benchmarks }))
		return input
	})
	const result = spawnSync(process.execPath, [script, ...inputs], {
		env: { ...process.env, TEVM_BENCH_REPORT_DIR: dir },
		encoding: 'utf8',
	})
	return { result, report: join(dir, 'report.json') }
}

test('valid package benchmarks reach the aggregate', (t) => {
	const { result, report } = aggregate(t, [row])
	assert.equal(result.status, 0, result.stderr)
	assert.equal(JSON.parse(readFileSync(report, 'utf8')).benchmarkCount, 1)
})

test('keeps distinct benchmarks whose names contain the key separator', (t) => {
	const { result, report } = aggregate(t, [
		{ ...row, suite: 'rpc::cache', name: 'getBalance' },
		{ ...row, suite: 'rpc', name: 'cache::getBalance' },
	])
	assert.equal(result.status, 0, result.stderr)
	assert.equal(JSON.parse(readFileSync(report, 'utf8')).benchmarkCount, 2)
})

for (const [reason, benchmarks] of [
	['missing benchmarks', undefined],
	['empty benchmarks', []],
	['invalid throughput', [{ ...row, hz: 0 }]],
	['duplicate benchmark', [row, row]],
]) {
	test(`rejects ${reason} before emitting a report`, (t) => {
		const { result, report } = aggregate(t, benchmarks)
		assert.notEqual(result.status, 0)
		assert.match(result.stderr, /bench\.json/)
		assert.equal(existsSync(report), false)
	})
}

test('rejects the same identity in two package artifacts', (t) => {
	const { result, report } = aggregate(t, [row], [{ ...row, hz: 500 }])
	assert.notEqual(result.status, 0)
	assert.match(result.stderr, /Duplicate benchmark @tevm\/fixture::rpc::getBalance in .*1-bench\.json/)
	assert.equal(existsSync(report), false)
})
