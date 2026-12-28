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
		return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: JSON.parse(init.body).params[0] }))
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
