import { once } from 'node:events'
import { createServer as createRawServer } from 'node:http'
import { createMemoryClient } from '@tevm/memory-client'
import { describe, expect, it } from 'vitest'
import { createHttpHandler } from './createHttpHandler.js'
import { createIpcServer } from './createIpcServer.js'
import { createServer } from './createServer.js'
import { createWebSocketServer } from './createWebSocketServer.js'
import { createJsonRpcFrameExtractor } from './internal/extractJsonRpcFrames.js'

describe('server hardening & framing regressions', () => {
	it('does not crash on EADDRINUSE when createServer attaches an internal WebSocketServer', async () => {
		const blocker = createRawServer()
		blocker.listen(0, '127.0.0.1')
		await once(blocker, 'listening')
		const port = (blocker.address() as { port: number }).port
		const client = createMemoryClient()
		const server = createServer(client)
		try {
			const errPromise = once(server, 'error')
			server.listen(port, '127.0.0.1')
			const [error] = await errPromise
			expect((error as NodeJS.ErrnoException).code).toBe('EADDRINUSE')
		} finally {
			await new Promise<void>((resolve) => blocker.close(() => resolve()))
			await client.tevmClose()
		}
	})

	it('rejects NaN and negative numeric limits eagerly across HTTP, WS, and IPC servers', () => {
		const client = createMemoryClient()
		try {
			expect(() => createHttpHandler(client, { maxBodySize: Number.NaN })).toThrow(RangeError)
			expect(() => createHttpHandler(client, { maxBatchSize: -1 })).toThrow(RangeError)
			expect(() => createHttpHandler(client, { requestTimeout: 0 })).toThrow(RangeError)
			expect(() => createIpcServer(client, {}, { maxMessageSize: Number.NaN })).toThrow(RangeError)
			expect(() => createIpcServer(client, {}, { maxBatchSize: -1 })).toThrow(RangeError)
			const httpServer = createRawServer()
			expect(() => createWebSocketServer(client, httpServer, { maxPayload: 0 })).toThrow(RangeError)
			expect(() => createWebSocketServer(client, httpServer, { maxBatchSize: Number.NaN })).toThrow(RangeError)
		} finally {
			void client.tevmClose()
		}
	})

	it('frames a 900 KB payload in 128-byte chunks in O(N) time with exact remainingBytes tracking', () => {
		const extractor = createJsonRpcFrameExtractor()
		const payload = `{"jsonrpc":"2.0","id":1,"method":"eth_call","params":["0x${'ab'.repeat(450_000)}"]}`
		const start = performance.now()
		const frames: string[] = []
		let remainingMismatch: string | null = null
		for (let i = 0; i < payload.length; i += 128) {
			const chunk = payload.slice(i, i + 128)
			frames.push(...extractor.push(chunk))
			if (i + 128 < payload.length && extractor.remainingBytes() !== i + 128 && remainingMismatch === null) {
				remainingMismatch = `offset=${i + 128} got=${extractor.remainingBytes()}`
			}
		}
		const elapsedMs = performance.now() - start
		expect(remainingMismatch).toBeNull()
		expect(frames).toEqual([payload])
		expect(extractor.remaining()).toBe('')
		expect(extractor.remainingBytes()).toBe(0)
		// Previously took ~7,590 ms via O(N^2) V8 ConsString flattening; O(N) completes in ~10-30 ms (guarded at 250 ms).
		expect(elapsedMs).toBeLessThan(250)
	})

	it('returns Allow: POST, OPTIONS on CORS-enabled 405 and Connection: close on 413', async () => {
		const client = createMemoryClient()
		const server = createRawServer(createHttpHandler(client, { cors: true, maxBodySize: 16 }))
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
		try {
			const getRes = await fetch(url, { method: 'GET' })
			expect(getRes.status).toBe(405)
			expect(getRes.headers.get('allow')).toBe('POST, OPTIONS')
			const bigRes = await fetch(url, { method: 'POST', body: `{"x":"${'a'.repeat(100)}"}` })
			expect(bigRes.status).toBe(413)
			expect(bigRes.headers.get('connection')).toBe('close')
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()))
			await client.tevmClose()
		}
	})
})
