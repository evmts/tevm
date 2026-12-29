import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { clientWith, httpHarness } from './runtimeSupport.mjs'

// Load the same source files in a workspace checkout without loading an addon.
const sources = new Map([
	['@tevm/node', './nodeProductionBoundary.mjs'],
	['@tevm/viem', '../../../extensions/viem/src/tevmViemExtension.js'],
	['@tevm/actions', '../../actions/src/index.js'],
	['@tevm/utils', '../../utils/src/decodeHardhatConsoleLog.js'],
])
registerHooks({
	resolve(specifier, context, next) {
		const source = sources.get(specifier)
		return source ? { url: new URL(source, import.meta.url).href, shortCircuit: true } : next(specifier, context)
	},
})
const { createLightClient } = await import('../../memory-client/src/createLightClient.js')
const { createTevmTransport } = await import('../../memory-client/src/createTevmTransport.js')

test('actual memory-client: sticky first-sync failure survives cleanup and all exposed observation paths', {
	timeout: 15000,
}, async () => {
	for (const failure of [Error('first sync'), { code: -32042 }, null, undefined, false, 0, '', 12n, Symbol('sync')]) {
		for (const cleanupFails of [false, true]) {
			let closes = 0,
				syncs = 0,
				rpcs = 0
			const backend = {
				rpc: async () => {
					rpcs++
					throw Error('RPC before sync')
				},
				sync: async () => {
					syncs++
					throw failure
				},
				status: () => {
					throw Error('status after failure')
				},
				close: async () => {
					closes++
					if (cleanupFails) throw Error('cleanup')
				},
			}
			const client = createLightClient({ backend, autoSync: true })
			const rejectsIdentity = async (action) => {
				let caught = false
				try {
					await action()
				} catch (error) {
					caught = true
					assert.equal(error, failure)
				}
				assert.equal(caught, true)
			}
			await rejectsIdentity(() => client.tevmReady())
			for (let i = 0; i < 3; i++) {
				await rejectsIdentity(() => client.tevmReady())
				await rejectsIdentity(() => client.tevmLightSync())
				await rejectsIdentity(() => client.tevmLightStatus())
			}
			await assert.rejects(client.getBlockNumber())
			assert.equal(syncs, 1)
			assert.equal(closes, 1)
			assert.equal(rpcs, 0)
			await client.tevmClose().catch(() => {})
			await assert.rejects(client.tevmReady(), /engine is closed/)
			assert.equal(closes, 1)
		}
	}
})

test('actual transport: supplied engine metadata conflicts reject and mutations are never retried', async () => {
	for (let id = 1; id <= 128; id++) {
		let calls = 0
		const failure = Error(`mutation ${id}`)
		const engine = {
			request: async () => {
				calls++
				throw failure
			},
		}
		assert.throws(() => createTevmTransport({ engine, chainId: id, common: { id: id + 1 } }), /conflicts/)
		assert.equal(calls, 0)
		const transport = createTevmTransport({ engine, chainId: id, common: { id } })({})
		assert.equal(transport.config.retryCount, 0)
		await assert.rejects(transport.request({ method: 'eth_sendRawTransaction', params: ['0x00'] }))
		assert.equal(calls, 1)
	}
})

test('actual HTTP client: fresh block reads and no replay after local transport or RPC errors', {
	timeout: 15000,
}, async (t) => {
	const { createHttpClient } = await import('../../http-client/src/createHttpClient.js')
	const { createHttpHandler } = await import('../src/createHttpHandler.js')
	let block = 0n,
		mutationCalls = 0
	const seen = []
	const server = await httpHarness(
		t,
		createHttpHandler(
			clientWith(async (wire) => {
				const request = JSON.parse(wire)
				seen.push(request)
				if (request.method === 'eth_blockNumber')
					return JSON.stringify({ jsonrpc: '2.0', id: request.id, result: `0x${block.toString(16)}` })
				mutationCalls++
				if (request.method === 'rpcFailure')
					return JSON.stringify({
						jsonrpc: '2.0',
						id: request.id,
						error: { code: -32042, message: 'native failure', data: { attempt: mutationCalls } },
					})
				throw Error('mutation committed but response failed')
			}),
		),
	)
	const client = createHttpClient({ url: `http://127.0.0.1:${server.address().port}` })
	assert.equal(client.cacheTime, 0)
	for (let i = 0; i < 64; i++) {
		block = BigInt(i + 1)
		assert.equal(await client.getBlockNumber(), block)
	}
	assert.equal(seen.length, 64)
	for (let i = 0; i < 8; i++) {
		await assert.rejects(client.request({ method: i % 2 ? 'rpcFailure' : 'eth_sendRawTransaction', params: ['0x00'] }))
		assert.equal(mutationCalls, i + 1)
	}
	// A positive cache control rejects this workload without changing production configuration.
	const viem = await import('viem')
	const cached = viem.createPublicClient({
		cacheTime: 60000,
		transport: viem.http(`http://127.0.0.1:${server.address().port}`, { retryCount: 0 }),
	})
	block = 1000n
	assert.equal(await cached.getBlockNumber(), 1000n)
	block = 1001n
	assert.equal(await cached.getBlockNumber(), 1000n)
	assert.equal(await client.getBlockNumber(), 1001n)
	const retrying = viem.createPublicClient({
		transport: viem.http(`http://127.0.0.1:${server.address().port}`, { retryCount: 1, retryDelay: 0 }),
	})
	const before = mutationCalls
	await assert.rejects(retrying.request({ method: 'eth_sendRawTransaction', params: ['0x00'] }))
	assert.equal(mutationCalls, before + 2)
})

test('actual engine: 256 queued mutations emit every intervening block in order and survive observer failure', {
	timeout: 15000,
}, async () => {
	const { createZevmEngine } = await import('../../node/src/createZevmEngine.js')
	let head = 0n,
		closes = 0
	const calls = []
	const engine = createZevmEngine({
		backend: {
			rpc: async (wire) => {
				const request = JSON.parse(wire)
				calls.push(request.method)
				let result
				if (request.method === 'eth_blockNumber') result = `0x${head.toString(16)}`
				else if (request.method === 'eth_getBlockByNumber') result = { number: request.params[0], transactions: [] }
				else if (request.method === 'mutate') {
					head++
					result = { head: `0x${head.toString(16)}` }
				} else throw Error(`unexpected method ${request.method}`)
				return JSON.stringify({ jsonrpc: '2.0', id: request.id, result })
			},
			close: () => {
				closes++
			},
		},
	})
	const blocks = [],
		errors = []
	engine.events.on('error', (error) => errors.push(error))
	engine.events.on('block', () => {
		throw Error('observer failure')
	})
	engine.events.on('block', (block) => blocks.push(block.number))
	try {
		await engine.ready()
		const results = await Promise.all(Array.from({ length: 256 }, () => engine.request({ method: 'mutate' })))
		const expected = Array.from({ length: 256 }, (_, i) => `0x${(i + 1).toString(16)}`)
		assert.deepEqual(blocks, expected)
		assert.deepEqual(
			results.map((result) => result.head),
			expected,
		)
		assert.equal(errors.length, 256)
		assert.equal(calls.filter((method) => method === 'mutate').length, 256)
		assert.equal(calls.filter((method) => method === 'eth_getBlockByNumber').length, 256)
	} finally {
		await engine.close()
	}
	assert.equal(closes, 1)
})

test('block poller: generated missing-block retries, gap bounds and baseline rollback', async () => {
	const { EventEmitter } = await import('node:events')
	const { createBlockPoller } = await import('../../node/src/createBlockPoller.js')
	for (let gap = 1; gap <= 128; gap++) {
		const events = new EventEmitter(),
			blocks = [],
			queued = [],
			fetched = []
		let head = 100n,
			missing = true
		events.on('block', (block) => blocks.push(block.number))
		const poller = createBlockPoller({
			enqueue: async (work) => {
				queued.push(work)
			},
			events,
			isClosed: () => false,
			observe: (work) => work(),
			execute: async (request) => {
				if (request.method === 'eth_blockNumber') return `0x${head.toString(16)}`
				fetched.push(request.params[0])
				if (missing) {
					missing = false
					return null
				}
				return { number: request.params[0] }
			},
		})
		try {
			poller.onChange('block')
			await queued.shift()()
			assert.equal(poller.needsBaseline(), false)
			head += BigInt(gap)
			await poller.poll()
			assert.deepEqual(blocks, [])
			await poller.poll()
			const expected =
				gap <= 64 ? Array.from({ length: gap }, (_, i) => `0x${(101 + i).toString(16)}`) : [`0x${head.toString(16)}`]
			assert.deepEqual(blocks, expected)
			assert.equal(fetched[0], fetched[1])
			// A head rewind resets baseline and never emits old blocks.
			head = 1n
			await poller.poll()
			assert.deepEqual(blocks, expected)
			head = 2n
			await poller.poll()
			assert.deepEqual(blocks, [...expected, '0x2'])
		} finally {
			poller.stop()
		}
	}
})
