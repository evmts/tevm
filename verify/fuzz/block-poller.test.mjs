// Drive the real poller with serialized calls and no wall-clock ticks.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { createBlockPoller } from '../../packages/node/src/createBlockPoller.js'

const seed = Number(process.env.FUZZ_SEED ?? 1227)
assert.ok(Number.isSafeInteger(seed) && seed >= 0 && seed <= 0xffffffff, 'FUZZ_SEED must be a uint32')

// Model the requested range and its successful prefix independently of the poller's loop.
function predict(cursor, head, fault, at) {
	const empty = { cursor: head, requests: [], emitted: [], threw: false }
	if (fault === 'replaceHead') return { ...empty, cursor: null }
	if (cursor === null || head <= cursor) return empty
	const gap = head - cursor
	const range = gap > 64n ? [head] : Array.from({ length: Number(gap) }, (_, i) => cursor + BigInt(i + 1))
	if (fault === 'ok' || at >= range.length) return { ...empty, emitted: range, requests: range }
	return {
		cursor: fault === 'replaceBlock' ? null : range[at] - 1n,
		requests: range.slice(0, at + 1),
		emitted: range.slice(0, at),
		threw: fault === 'throw',
	}
}

test(`block poller retry and subscription isolation, seed ${seed}`, async (t) => {
	t.mock.timers.enable({ apis: ['setInterval'] })
	const events = new EventEmitter()
	const failure = new Error('scripted fetch failure')
	let cursor = null
	let step = 0
	let head
	let fault
	let at
	const requests = []
	const emitted = []
	const listen = (block) => emitted.push(block.number)
	function replace() {
		events.off('block', listen)
		poller.onChange('block')
		events.on('block', listen)
		poller.onChange('block')
	}
	const poller = createBlockPoller({
		events,
		isClosed: () => false,
		enqueue: async () => {}, // Drive baseline polls explicitly.
		observe: (work) => work(),
		execute: async ({ method, params }) => {
			await Promise.resolve()
			if (method === 'eth_blockNumber') {
				if (fault === 'replaceHead') replace()
				return `0x${head.toString(16)}`
			}
			assert.equal(method, 'eth_getBlockByNumber')
			const number = BigInt(params[0])
			requests.push(number)
			if (requests.length - 1 === at) {
				if (fault === 'replaceBlock') replace()
				if (fault === 'null') return null
				if (fault === 'throw') throw failure
			}
			return { number }
		},
	})
	async function poll(nextHead, mode = 'ok', index = 0) {
		head = nextHead
		fault = mode
		at = index
		requests.length = emitted.length = 0
		const label = `FUZZ_SEED=${seed} step=${++step} cursor=${cursor} head=${head} fault=${fault} at=${at}`
		const expected = predict(cursor, head, fault, at)
		if (expected.threw) await assert.rejects(poller.poll(), (error) => error === failure, label)
		else await poller.poll()
		assert.deepEqual(requests, expected.requests, label)
		assert.deepEqual(emitted, expected.emitted, label)
		cursor = expected.cursor
		assert.equal(poller.needsBaseline(), cursor === null, label)
	}

	events.on('block', listen)
	poller.onChange('block')
	try {
		// Above Number.MAX_SAFE_INTEGER, hit both sides of the clamp and retry a partial prefix.
		const base = 1n << 60n
		await poll(base)
		await poll(base + 64n, 'null', 62)
		await poll(base + 64n)
		await poll(base + 129n, 'throw')
		await poll(base + 129n)
		await poll(base, 'replaceHead')
		await poll(base)
		await poll(base + 63n, 'replaceBlock', 2)
		await poll(base + 64n)
		await poll(base)

		let state = seed
		const pick = (values) => {
			state = (Math.imul(state, 1664525) + 1013904223) >>> 0
			return values[Math.floor((state / 2 ** 32) * values.length)]
		}
		for (let i = 0; i < 512; i++) {
			const target = head + pick([-7n, 0n, 1n, 2n, 63n, 64n, 65n, 1024n])
			const mode = pick(['ok', 'replaceHead', 'replaceBlock', 'null', 'throw'])
			await poll(target, mode, pick([0, 0, 1, 2, 31, 62, 63]))
			if (mode !== 'ok') await poll(target)
		}
		t.diagnostic(`poller steps: ${step}`)
	} finally {
		poller.stop()
	}
})
