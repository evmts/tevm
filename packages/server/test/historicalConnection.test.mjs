import assert from 'node:assert/strict'
import test from 'node:test'
import { createRpcConnection } from '../src/internal/createRpcConnection.js'
import { rng } from './runtimeSupport.mjs'

const rpcError = (id, code, message, data) => ({
	jsonrpc: '2.0',
	id,
	error: { code, message, ...(data === undefined ? {} : { data }) },
})

test('connection: mixed batches flush native chunks in order around host unsubscribe', async () => {
	const random = rng(902)
	for (let round = 0; round < 128; round++) {
		const input = []
		const expected = []
		const chunks = []
		let chunk = []
		for (let i = 0; i < 24; i++) {
			const id = `${round}:${i}`
			if (random() % 3 === 0) {
				if (chunk.length) chunks.push(chunk)
				chunk = []
				input.push({ jsonrpc: '2.0', id, method: 'eth_unsubscribe', params: ['0xabsent'] })
				expected.push({ jsonrpc: '2.0', id, result: false })
			} else {
				const item = { jsonrpc: '2.0', ...(i % 5 ? { id } : {}), method: 'native', params: [random()] }
				input.push(item)
				chunk.push(item)
				if (Object.hasOwn(item, 'id')) expected.push({ jsonrpc: '2.0', id, result: item.params })
			}
		}
		if (chunk.length) chunks.push(chunk)
		const dispatched = []
		const sent = []
		const engine = {
			rpc: async (wire) => {
				const values = JSON.parse(wire)
				dispatched.push(values)
				const results = values
					.filter((item) => Object.hasOwn(item, 'id'))
					.map((item) => ({ jsonrpc: '2.0', id: item.id, result: item.params }))
				return results.length ? JSON.stringify(results) : null
			},
			request: async () => {
				throw new Error('no filter installation expected')
			},
		}
		const connection = createRpcConnection(engine, (wire) => sent.push(wire))
		await connection.rpc(JSON.stringify(input))
		assert.deepEqual(dispatched, chunks)
		assert.deepEqual(
			sent.map((wire) => JSON.parse(wire)),
			[expected],
		)
		await connection.close()
	}
})

test('connection: malformed subscription shapes, caps and native error data preserve exact diagnostics', async () => {
	const sent = []
	const failure = { code: -32042, shortMessage: 'native Ω', data: { bytes: '0x00', deep: [null, false] } }
	const engine = {
		rpc: async () => {
			throw new Error('unexpected raw RPC')
		},
		request: async () => {
			throw failure
		},
	}
	const connection = createRpcConnection(engine, (wire) => sent.push(JSON.parse(wire)), { maxBatchSize: 2 })
	for (const params of [
		undefined,
		null,
		{},
		[],
		['unsupported'],
		['logs', null],
		['logs', []],
		['newHeads', {}],
		['logs', {}, 1],
	]) {
		await connection.rpc(
			JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'eth_subscribe', ...(params === undefined ? {} : { params }) }),
		)
		assert.deepEqual(sent.pop(), rpcError(0, -32602, 'Invalid params'))
	}
	await connection.rpc(JSON.stringify({ jsonrpc: '2.0', id: 'error', method: 'eth_subscribe', params: ['logs'] }))
	assert.deepEqual(sent.pop(), rpcError('error', failure.code, failure.shortMessage, failure.data))
	await connection.rpc('[1,2,3]')
	assert.deepEqual(sent.pop(), rpcError(null, -32600, 'Batch size exceeds limit of 2'))
	await connection.close()
	const capped = createRpcConnection(engine, (wire) => sent.push(JSON.parse(wire)), { maxSubscriptions: 0 })
	await capped.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_subscribe","params":["logs"]}')
	assert.deepEqual(sent.pop(), rpcError(1, -32005, 'Subscription limit exceeded: at most 0 per connection'))
	await capped.close()
})

test('connection: close while native response pending suppresses late sends', async () => {
	let release
	const waiting = new Promise((resolve) => {
		release = resolve
	})
	let entered
	const started = new Promise((resolve) => {
		entered = resolve
	})
	const sent = []
	const connection = createRpcConnection(
		{
			rpc: async () => {
				entered()
				return waiting
			},
			request: async () => {},
		},
		(wire) => sent.push(wire),
	)
	const pending = connection.rpc('{"id":1,"method":"slow"}')
	await started
	await connection.close()
	release('{"jsonrpc":"2.0","id":1,"result":null}')
	await pending
	assert.deepEqual(sent, [])
})
