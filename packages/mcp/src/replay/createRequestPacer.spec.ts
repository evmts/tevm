import { expect, it } from 'vitest'
import { createRequestPacer } from './createRequestPacer.js'
import { createRpcRequester } from './createRpcRequester.js'

it('halves the limit once per burst and recovers', async () => {
	const pacer = createRequestPacer()
	expect(pacer.limit()).toBe(16)
	pacer.refused(20)
	pacer.refused(20)
	expect(pacer.limit()).toBe(8)
	const started = Date.now()
	await Promise.all(Array.from({ length: 40 }, () => pacer.run(async () => undefined)))
	expect(Date.now() - started).toBeGreaterThanOrEqual(15)
	expect(pacer.limit()).toBe(12)
})

it('finishes a burst against an endpoint that accepts few requests at once', async () => {
	let active = 0
	let refused = 0
	const fetch = (async (_url: string, init: { body: string }) => {
		active++
		const tooMany = active > 4
		await new Promise((resolve) => setTimeout(resolve, 2))
		active--
		if (tooMany) {
			refused++
			return new Response('slow down', { status: 429 })
		}
		const body = JSON.parse(init.body)
		if (Array.isArray(body)) return Response.json({ error: { code: -32600, message: 'no batches' } }, { status: 400 })
		return Response.json({ jsonrpc: '2.0', id: 1, result: body.params[0] })
	}) as unknown as typeof globalThis.fetch
	const request = createRpcRequester('http://127.0.0.1:1', { fetch })
	const results = await Promise.all(Array.from({ length: 120 }, (_, index) => request('eth_getStorageAt', [index])))
	expect(results).toEqual(Array.from({ length: 120 }, (_, index) => index))
	expect(refused).toBeGreaterThan(0)
})

it.each(['null', '"text"', '7', '<h1>login</h1>'])('names an endpoint that answers with %s', async (body) => {
	const request = createRpcRequester('http://127.0.0.1:1', { fetch: async () => new Response(body) })
	await expect(request('eth_chainId', [])).rejects.toThrow('eth_chainId: HTTP 200 without a JSON-RPC body')
})

it('stops after the second request without an answer', async () => {
	let requests = 0
	const fetch = (async (_url: string, init: { signal: AbortSignal }) => {
		requests++
		return new Promise((_resolve, reject) => {
			init.signal.addEventListener('abort', () => reject(init.signal.reason))
		})
	}) as unknown as typeof globalThis.fetch
	const request = createRpcRequester('http://127.0.0.1:1', { fetch, timeoutMs: 20 })
	await expect(request('eth_chainId', [])).rejects.toThrow('eth_chainId: no answer within 0.02 seconds')
	expect(requests).toBe(2)
})

/** An endpoint that accepts batches of at most `limit` calls and answers each read with its own address. */
const batchEndpoint = (limit: number, answer: (calls: any[]) => unknown[] = (calls) => calls.map(reply)) => {
	const sizes: number[] = []
	const fetch = (async (_url: string, init: { body: string }) => {
		const body = JSON.parse(init.body)
		if (!Array.isArray(body)) {
			sizes.push(1)
			return Response.json(reply(body))
		}
		if (body.length > limit)
			return Response.json({ error: { code: -32600, message: 'batch too large' } }, { status: 400 })
		sizes.push(body.length)
		return Response.json(answer(body))
	}) as unknown as typeof globalThis.fetch
	return { sizes, request: createRpcRequester('http://127.0.0.1:1', { fetch }) }
}
const reply = ({ id, params }: { id: number; params: unknown[] }) => ({ jsonrpc: '2.0', id, result: params[0] })
const indexes = Array.from({ length: 120 }, (_, index) => index)

it.each([
	[1_000, 3],
	[10, 12],
	[3, 40],
	[1, 120],
])('reads 120 values from an endpoint with a batch limit of %i', async (limit, most) => {
	const { sizes, request } = batchEndpoint(limit)
	expect(await Promise.all(indexes.map((index) => request('eth_getCode', [index])))).toEqual(indexes)
	expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(120)
	expect(sizes.length).toBeLessThanOrEqual(most)
})

it('matches answers by id, asks again for missing ones and keeps errors apart', async () => {
	const { request } = batchEndpoint(1_000, (calls) =>
		calls
			.slice(0, -1)
			.toReversed()
			.map((call) =>
				call.params[0] === 3 ? { id: call.id, error: { code: -32000, message: 'missing trie node' } } : reply(call),
			),
	)
	const results = await Promise.allSettled(indexes.slice(0, 20).map((index) => request('eth_getCode', [index])))
	expect(results.map((result) => (result.status === 'fulfilled' ? result.value : 'failed'))).toEqual(
		indexes.slice(0, 20).map((index) => (index === 3 ? 'failed' : index)),
	)
	expect(results[3]).toMatchObject({ reason: new Error('eth_getCode: missing trie node') })
})
