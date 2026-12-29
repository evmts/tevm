import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createBlockPoller } from '../../node/src/createBlockPoller.js'
import { parseLossless } from '../src/internal/parseLossless.js'

test('precision model: ten audited proofs; emitted token/replay vectors match production lossless parsing', {
	timeout: 30000,
}, async () => {
	const output = execFileSync(
		process.env.LEAN ?? 'lean',
		['--run', fileURLToPath(new URL('./formal/Precision.lean', import.meta.url))],
		{ encoding: 'utf8', timeout: 25000 },
	)
	const axioms = output.split('\n').filter((line) => line.startsWith("'PrecisionHistory."))
	assert.equal(axioms.length, 10)
	for (const line of axioms) {
		const names =
			line
				.match(/\[([^\]]*)\]/)?.[1]
				?.split(',')
				.map((name) => name.trim())
				.filter(Boolean) ?? []
		for (const name of names) assert.ok(['propext', 'Quot.sound', 'Classical.choice'].includes(name), line)
	}
	const tokens = output
		.split('\n')
		.filter((line) => line.startsWith('token,'))
		.map((line) => line.slice(6))
	assert.equal(tokens.length, 6)
	for (const token of tokens) {
		const wire = `{"id":${token},"data":[${token}]}`
		assert.equal(JSON.stringify(parseLossless(wire)), wire)
		assert.notEqual(JSON.stringify(JSON.parse(wire)), wire)
	}
	const replays = output.split('\n').filter((line) => line.startsWith('replay,'))
	assert.equal(replays.length, 129)
	for (const line of replays) {
		const [, gap, count] = line.split(',')
		const events = new EventEmitter(),
			queued = []
		let head = 0,
			delivered = 0
		events.on('block', () => delivered++)
		const poller = createBlockPoller({
			events,
			enqueue: async (work) => {
				queued.push(work)
			},
			observe: (work) => work(),
			isClosed: () => false,
			execute: async (request) =>
				request.method === 'eth_blockNumber' ? `0x${head.toString(16)}` : { number: request.params[0] },
		})
		try {
			poller.onChange('block')
			await queued.shift()()
			head = Number(gap)
			await poller.poll()
			assert.equal(delivered, Number(count))
		} finally {
			poller.stop()
		}
	}
})
