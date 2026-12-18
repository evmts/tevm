import { createZevmEngine, type EngineRequest, type JsonValue } from '@tevm/node'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRpcConnection } from './createRpcConnection.js'

beforeEach(() => {
	vi.useFakeTimers()
})
afterEach(() => {
	vi.useRealTimers()
})

const subscribe = async (
	lookup: (hash: string) => JsonValue | Promise<JsonValue>,
	uninstallHead?: () => Promise<void>,
) => {
	const batches = [['0xaa', '0xbb'], ['0xcc']]
	const lookups: string[] = []
	const removed: JsonValue[] = []
	const messages: unknown[] = []
	const engine = {
		rpc: async () => null,
		request: async ({ method, params }: EngineRequest) => {
			if (method === 'eth_newBlockFilter') return '0xf1'
			if (method === 'eth_newPendingTransactionFilter') return '0xf2'
			if (method === 'eth_getFilterChanges') return params?.[0] === '0xf1' ? (batches.shift() ?? []) : ['0x11']
			if (method === 'eth_getBlockByHash') {
				const hash = String(params?.[0])
				lookups.push(hash)
				return lookup(hash)
			}
			if (method === 'eth_uninstallFilter') {
				removed.push(params![0]!)
				if (params?.[0] === '0xf1') await uninstallHead?.()
			}
			return true
		},
	}
	const conn = createRpcConnection(engine, (json) => messages.push(JSON.parse(json)))
	const request = (method: string, param: string) =>
		conn.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [param] }))
	await request('eth_subscribe', 'newHeads')
	await request('eth_subscribe', 'newPendingTransactions')
	messages.length = 0
	return { conn, messages, lookups, batches, removed, unsubscribe: () => request('eth_unsubscribe', '0x1') }
}

const notification = (subscription: string, result: JsonValue) => ({
	jsonrpc: '2.0',
	method: 'eth_subscription',
	params: { subscription, result },
})
const pending = notification('0x2', '0x11')
const head = (hash: string) => notification('0x1', { hash })

it.each(['throws', 'returns null'])('drains a head batch in order when the first lookup %s', async (mode) => {
	let first = true
	const { conn, messages, lookups, batches } = await subscribe((hash) => {
		if (!first) return { hash }
		first = false
		if (mode === 'throws') throw new Error('busy')
		return null
	})
	try {
		await vi.advanceTimersByTimeAsync(50)
		expect(messages).toEqual([pending])
		await vi.advanceTimersByTimeAsync(50)
		expect(batches).toEqual([['0xcc']])
		await vi.advanceTimersByTimeAsync(50)
		expect(lookups).toEqual(['0xaa', '0xaa', '0xbb', '0xcc'])
		expect(messages).toEqual([pending, head('0xaa'), head('0xbb'), pending, head('0xcc'), pending])
	} finally {
		await conn.close()
	}
})

it.each([false, true])(
	'reports the missing hash once and retries only failed cleanup on close (uninstall fails: %s)',
	async (fails) => {
		let first = true
		const { conn, messages, lookups, removed } = await subscribe(
			(hash) => (hash === '0xaa' ? { hash } : null),
			async () => {
				if (fails && first) {
					first = false
					throw new Error('backend busy')
				}
			},
		)
		try {
			await vi.advanceTimersByTimeAsync(200)
			expect(lookups).toEqual(['0xaa', '0xbb', '0xbb', '0xbb'])
			expect(removed).toEqual(['0xf1'])
			expect(messages).toEqual([
				head('0xaa'),
				pending,
				pending,
				{
					jsonrpc: '2.0',
					method: 'eth_subscription',
					params: {
						subscription: '0x1',
						error: {
							code: -32000,
							message: 'Unable to resolve newHeads block after 3 attempts',
							data: { blockHash: '0xbb' },
						},
					},
				},
				pending,
				pending,
			])
			await conn.close()
			await conn.close()
			expect(removed.sort()).toEqual(fails ? ['0xf1', '0xf1', '0xf2'] : ['0xf1', '0xf2'])
			expect(vi.getTimerCount()).toBe(0)
		} finally {
			await conn.close()
		}
	},
)

it('still removes active filters when terminal cleanup fails again on close', async () => {
	const engine = createZevmEngine()
	let heads = ''
	let backendBusy = true
	let pending = ''
	const messages: unknown[] = []
	const conn = createRpcConnection(
		{
			rpc: engine.rpc,
			request: async (request) => {
				if (request.method === 'eth_getBlockByHash') throw new Error('header unavailable')
				if (request.method === 'eth_uninstallFilter' && request.params?.[0] === heads) {
					if (backendBusy) {
						backendBusy = false
						throw new Error('backend busy')
					}
					// The retry reaches the native registry but its response is lost.
					await engine.request(request)
					throw new Error('connection interrupted')
				}
				const result = await engine.request(request)
				if (request.method === 'eth_newBlockFilter') heads = String(result)
				if (request.method === 'eth_newPendingTransactionFilter') pending = String(result)
				return result
			},
		},
		(json) => messages.push(JSON.parse(json)),
	)
	try {
		await conn.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] }))
		await conn.rpc(
			JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_subscribe', params: ['newPendingTransactions'] }),
		)
		const changes = (filter: string) => engine.request({ method: 'eth_getFilterChanges', params: [filter] })
		expect(await changes(pending)).toEqual([])
		await engine.request({ method: 'evm_mine' })
		await vi.waitFor(
			() =>
				expect(messages.at(-1)).toMatchObject({
					method: 'eth_subscription',
					params: { subscription: '0x1', error: { code: -32000 } },
				}),
			{ timeout: 3000 },
		)
		expect(await changes(heads)).toEqual([])
		expect(await changes(pending)).toEqual([])
		const missing = { code: -32000, shortMessage: 'filter not found' }
		await conn.close()
		await expect(changes(heads)).rejects.toMatchObject(missing)
		await expect(changes(pending)).rejects.toMatchObject(missing)
		expect(vi.getTimerCount()).toBe(0)
		const repeated: EngineRequest[] = []
		engine.events.on('request', (request) => repeated.push(request))
		await conn.close()
		expect(repeated).toEqual([])
	} finally {
		await conn.close()
		await engine.close()
	}
})

it('retries a terminal uninstall that rejects while close is in progress', async () => {
	const deferred = Promise.withResolvers<void>()
	let attempts = 0
	const { conn, removed } = await subscribe(
		() => null,
		async () => {
			if (++attempts === 1) await deferred.promise
		},
	)
	try {
		await vi.advanceTimersByTimeAsync(150)
		expect(removed).toEqual(['0xf1'])
		const closing = conn.close()
		deferred.reject(new Error('backend busy'))
		await closing
		expect(removed.sort()).toEqual(['0xf1', '0xf1', '0xf2'])
	} finally {
		deferred.resolve()
		await conn.close()
	}
})

it.each(['close', 'unsubscribe'])('discards pending head lookups on %s', async (mode) => {
	const { conn, unsubscribe, lookups, removed } = await subscribe(() => null)
	try {
		await vi.advanceTimersByTimeAsync(50)
		if (mode === 'close') await conn.close()
		else await unsubscribe()
		await vi.advanceTimersByTimeAsync(200)
		expect(lookups).toEqual(['0xaa'])
		expect(removed).toContain('0xf1')
	} finally {
		await conn.close()
	}
})

it('stops an in-flight batch when the subscription is cancelled', async () => {
	const deferred = Promise.withResolvers<JsonValue>()
	const { conn, unsubscribe, messages, lookups } = await subscribe(() => deferred.promise)
	try {
		await vi.advanceTimersByTimeAsync(100)
		await unsubscribe()
		deferred.resolve({ hash: '0xaa' })
		await vi.advanceTimersByTimeAsync(50)
		expect(lookups).toEqual(['0xaa'])
		expect(messages).not.toContainEqual(head('0xaa'))
	} finally {
		await conn.close()
	}
})

it('stops the timer when the last active head subscription fails permanently', async () => {
	const { conn, removed } = await subscribe(() => null)
	try {
		await conn.rpc(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_unsubscribe', params: ['0x2'] }))
		await vi.advanceTimersByTimeAsync(150)
		expect(removed).toEqual(['0xf2', '0xf1'])
		expect(vi.getTimerCount()).toBe(0)
	} finally {
		await conn.close()
	}
})
