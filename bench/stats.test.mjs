import assert from 'node:assert/strict'
import { test } from 'node:test'
import { quantile, summarize } from './stats.mjs'

test('quantile interpolates between ranks', () => {
	assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3)
	assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5)
	assert.equal(quantile([10], 0.99), 10)
	assert.equal(quantile([0, 100], 0.95), 95)
	assert.throws(() => quantile([], 0.5), RangeError)
})

test('summarize reports order statistics of unsorted samples', () => {
	const summary = summarize([5, 1, 4, 2, 3])
	assert.deepEqual(summary, { n: 5, min: 1, median: 3, p95: 4.8, p99: 4.96, max: 5, iqr: 2 })
})

test('invalid timing samples cannot become null statistics in JSON', () => {
	for (const value of [NaN, Infinity, -Infinity]) assert.throws(() => summarize([1, value]), RangeError)
})
