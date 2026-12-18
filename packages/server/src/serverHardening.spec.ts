import { EventEmitter, once } from 'node:events'
import { createServer as createRawServer } from 'node:http'
import { createMemoryClient } from '@tevm/memory-client'
import { describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { createHttpHandler } from './createHttpHandler.js'
import { createIpcServer } from './createIpcServer.js'
import { createServer } from './createServer.js'
import { createWebSocketServer } from './createWebSocketServer.js'
import { createRpcConnection } from './internal/createRpcConnection.js'
import { createJsonRpcFrameExtractor } from './internal/extractJsonRpcFrames.js'
import { getRequestBody } from './internal/getRequestBody.js'
import {
	drainRetiringFilters,
	installSubscriptionFilter,
	pollOneSubscription,
	safeErrorData,
} from './internal/subscriptionHelpers.js'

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

	it('covers subscriptionHelpers error serialization, mid-install close, retiring filter drain, and frame surrogate boundaries', async () => {
		const cyclic: Record<string, unknown> = {}
		cyclic['self'] = cyclic
		expect(safeErrorData(undefined)).toEqual({})
		expect(safeErrorData(null)).toEqual({ data: null })
		expect(safeErrorData('msg')).toEqual({ data: 'msg' })
		expect(safeErrorData(true)).toEqual({ data: true })
		expect(safeErrorData(7)).toEqual({ data: 7 })
		expect(safeErrorData(Number.NaN)).toEqual({})
		expect(safeErrorData({ nested: 1 })).toEqual({ data: { nested: 1 } })
		expect(safeErrorData(() => {})).toEqual({})
		expect(safeErrorData(cyclic)).toEqual({})

		// Mid-install close uninstalls the filter (and swallows uninstall error during teardown).
		const uninstalled: string[] = []
		const closingEngine = {
			request: async ({ method, params }: { method: string; params?: unknown[] }) => {
				if (method === 'eth_newBlockFilter') return '0xf1'
				if (method === 'eth_uninstallFilter') {
					uninstalled.push(String(params?.[0]))
					throw new Error('uninstall boom')
				}
				return false
			},
		}
		expect(await installSubscriptionFilter(closingEngine as never, 'newHeads', undefined, () => true)).toBeNull()
		expect(uninstalled).toEqual(['0xf1'])

		// drainRetiringFilters keeps transient failures and drops filter-not-found / succeeded entries.
		const retiring = new Set(['0xkeep', '0xgone', '0xok'])
		await drainRetiringFilters(
			{
				request: async ({ params }: { method: string; params?: unknown[] }) => {
					const id = params?.[0]
					if (id === '0xkeep') throw new Error('transient timeout')
					if (id === '0xgone') throw new Error('filter not found')
					return true
				},
			} as never,
			retiring,
		)
		expect([...retiring]).toEqual(['0xkeep'])

		// Split UTF-16 surrogate pair across adjacent chunks + remaining single-part flush.
		const extractor = createJsonRpcFrameExtractor()
		const emoji = '\uD83D\uDE00' // 4 UTF-8 bytes
		expect(extractor.push(`{"a":"${emoji[0]}`)).toEqual([])
		expect(extractor.push(`${emoji[1]}"}`)).toEqual([`{"a":"${emoji}"}`])
		expect(extractor.push('   ')).toEqual([])
		expect(extractor.push('{"b":1')).toEqual([])
		expect(extractor.remaining()).toBe('{"b":1')
		expect(extractor.push('')).toEqual([])
	})

	it('covers createRpcConnection batch/close retirement and getRequestBody aborted/pause edge cases', async () => {
		// Batch throws mid-way after creating a subscription -> pending filter is retired.
		let releaseInstall!: () => void
		const installGate = new Promise<void>((resolve) => {
			releaseInstall = resolve
		})
		const uninstallCalls: string[] = []
		const engine = {
			request: async ({ method, params }: { method: string; params?: unknown[] }) => {
				if (method === 'eth_newBlockFilter') {
					await installGate
					return '0xf9'
				}
				if (method === 'eth_uninstallFilter') {
					uninstallCalls.push(String(params?.[0]))
					return true
				}
				return false
			},
			rpc: async () => {
				throw new Error('batch rpc failure')
			},
		}
		const sent: string[] = []
		const conn = createRpcConnection(engine as never, (json) => sent.push(json))
		releaseInstall()
		await expect(
			conn.rpc(
				JSON.stringify([
					{ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] },
					{ jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
				]),
			),
		).rejects.toThrow('batch rpc failure')
		await conn.close()
		expect(uninstallCalls).toContain('0xf9')

		// Closing right after dispatch completes drains pendingActivations immediately.
		let resolveSub!: (v: string) => void
		const slowSub = new Promise<string>((r) => {
			resolveSub = r
		})
		let closedCheckCount = 0
		const engine2 = {
			request: async ({ method }: { method: string }) => {
				if (method === 'eth_newBlockFilter') return slowSub
				if (method === 'eth_uninstallFilter') {
					closedCheckCount++
					return true
				}
				return false
			},
			rpc: async () => null,
		}
		const conn2 = createRpcConnection(engine2 as never, () => {})
		const subPromise = conn2.rpc(
			JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] }),
		)
		await Promise.resolve()
		const closePromise = conn2.close()
		resolveSub('0xf10')
		await Promise.all([subPromise, closePromise])
		expect(closedCheckCount).toBeGreaterThanOrEqual(1)

		// getRequestBody: pre-aborted stream, late data after finish, and pause() on oversized payload.
		const abortedReq = Object.assign(new EventEmitter(), { aborted: true })
		const abortedRes = await getRequestBody(abortedReq as never)
		expect(abortedRes).toBeInstanceOf(Error)

		let paused = false
		const streamReq = Object.assign(new EventEmitter(), {
			pause() {
				paused = true
			},
		})
		const bodyPromise = getRequestBody(streamReq as never, { maxBodySize: 4 })
		streamReq.emit('data', Buffer.from('12345678'))
		streamReq.emit('data', Buffer.from('ignored'))
		streamReq.emit('end')
		const bodyErr = await bodyPromise
		expect(bodyErr).toBeInstanceOf(Error)
		expect(paused).toBe(true)
	})

	it('enforces WebSocket backpressure on inbound queue overflow and outbound bufferedAmount', async () => {
		let releaseRpc!: () => void
		const rpcGate = new Promise<void>((resolve) => {
			releaseRpc = resolve
		})
		const fakeClient = {
			transport: {
				tevm: {
					rpc: async () => {
						await rpcGate
						return '{"jsonrpc":"2.0","id":1,"result":"0x1"}'
					},
					request: async () => '0x1',
				},
			},
		}
		const httpServer = createRawServer()
		const wss = createWebSocketServer(fakeClient as never, httpServer)
		try {
			// Inbound queue overflow (>1024 pending messages) closes with 1008.
			const closeCodes: number[] = []
			const overflowSocket = Object.assign(new EventEmitter(), {
				readyState: WebSocket.OPEN,
				bufferedAmount: 0,
				send: () => {},
				terminate: () => {},
				close: (code: number) => {
					closeCodes.push(code)
					overflowSocket.emit('close')
				},
			})
			wss.emit('connection', overflowSocket as never, {} as never)
			overflowSocket.emit('error', new Error('peer reset'))
			for (let i = 0; i <= 1025; i++) {
				overflowSocket.emit('message', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'))
			}
			expect(closeCodes).toEqual([1008])

			// Outbound bufferedAmount > 16 MiB terminates stalled peer.
			let terminated = false
			const stalledSocket = Object.assign(new EventEmitter(), {
				readyState: WebSocket.OPEN,
				bufferedAmount: 17 * 1024 * 1024,
				send: () => {},
				terminate: () => {
					terminated = true
					stalledSocket.emit('close')
				},
				close: () => {},
			})
			wss.emit('connection', stalledSocket as never, {} as never)
			stalledSocket.emit('message', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'))
			releaseRpc()
			await new Promise((r) => setTimeout(r, 20))
			expect(terminated).toBe(true)
		} finally {
			await new Promise<void>((resolve) => wss.close(() => resolve()))
		}
	})

	it('enforces HTTP requestTimeout, maxBatchSize, same-batch subscribe/unsubscribe, and IPC backpressure', async () => {
		const client = createMemoryClient()
		const handler = createHttpHandler(client, { maxBatchSize: 1, requestTimeout: 25 })
		const server = createRawServer(handler)
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		const port = (server.address() as { port: number }).port
		const url = `http://127.0.0.1:${port}`
		try {
			// Batch exceeding maxBatchSize returns 413; non-array and invalid JSON pass through cleanly.
			const overBatch = await fetch(url, {
				method: 'POST',
				body: JSON.stringify([
					{ jsonrpc: '2.0', id: 1, method: 'eth_chainId' },
					{ jsonrpc: '2.0', id: 2, method: 'eth_chainId' },
				]),
			})
			expect(overBatch.status).toBe(413)
			const okObj = await fetch(url, {
				method: 'POST',
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId' }),
			})
			expect(okObj.status).toBe(200)
			const badJson = await fetch(url, { method: 'POST', body: '[not-json' })
			expect(badJson.status).toBe(200)

			// Stalled request body triggers requestTimeout timer and closes with 500.
			let destroyed = false
			let statusCode = 0
			let timeoutCb: (() => void) | undefined
			const stalledReq = Object.assign(new EventEmitter(), {
				method: 'POST',
				setTimeout: (_ms: number, cb: () => void) => {
					timeoutCb = cb
				},
				destroy: () => {
					destroyed = true
					stalledReq.emit('close')
				},
			})
			const fakeRes = {
				headersSent: false,
				writableEnded: false,
				destroyed: false,
				setHeader: () => {},
				writeHead: (code: number) => {
					statusCode = code
					return fakeRes
				},
				end: () => {
					fakeRes.writableEnded = true
				},
			}
			await handler(stalledReq as never, fakeRes as never)
			expect(destroyed).toBe(true)
			expect(statusCode).toBe(500)
			timeoutCb?.()
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()))
			await client.tevmClose()
		}

		// createRpcConnection: finite maxBatchSize non-subscription forwarding, same-batch subscribe+unsubscribe, and native non-array batch reply.
		const sent: string[] = []
		let filterCounter = 0
		const engine = {
			request: async ({ method }: { method: string }) => {
				if (method === 'eth_newBlockFilter') return `0xf${++filterCounter}`
				if (method === 'eth_uninstallFilter') return true
				return false
			},
			rpc: async (raw: string) => {
				if (raw.includes('single_obj')) return '{"jsonrpc":"2.0","id":9,"result":"0x1"}'
				return '{"jsonrpc":"2.0","id":1,"result":"0x1"}'
			},
		}
		const conn = createRpcConnection(engine as never, (json) => sent.push(json), { maxBatchSize: 4 })
		await conn.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}')
		await conn.rpc(
			JSON.stringify([
				{ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] },
				{ jsonrpc: '2.0', id: 2, method: 'eth_unsubscribe', params: ['0x1'] },
				{ jsonrpc: '2.0', id: 9, method: 'single_obj', params: [] },
			]),
		)
		expect(sent.length).toBe(2)
		const batchOut = JSON.parse(sent[1] ?? '[]') as Array<{ result?: unknown }>
		expect(batchOut[0]?.result).toBe('0x1')
		expect(batchOut[1]?.result).toBe(true)
		await conn.close()

		// IPC server backpressure: >1024 queued frames and >16 MiB writableLength abort cleanly.
		let releaseIpc!: () => void
		const ipcGate = new Promise<void>((resolve) => {
			releaseIpc = resolve
		})
		const ipcClient = {
			transport: {
				tevm: {
					rpc: async () => {
						await ipcGate
						return '{"jsonrpc":"2.0","id":1,"result":"0x1"}'
					},
					request: async () => '0x1',
				},
			},
		}
		const ipcServer = createIpcServer(ipcClient as never)
		try {
			let overflowDestroyed = false
			const overflowSock = Object.assign(new EventEmitter(), {
				destroyed: false,
				writableLength: 0,
				write: () => {},
				destroy: () => {
					overflowDestroyed = true
					overflowSock.destroyed = true
					overflowSock.emit('close')
				},
			})
			ipcServer.emit('connection', overflowSock as never)
			const manyFrames = `${'{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}\n'.repeat(1026)}`
			overflowSock.emit('data', Buffer.from(manyFrames))
			expect(overflowDestroyed).toBe(true)

			let stalledDestroyed = false
			const stalledSock = Object.assign(new EventEmitter(), {
				destroyed: false,
				writableLength: 17 * 1024 * 1024,
				write: () => {},
				destroy: () => {
					stalledDestroyed = true
					stalledSock.destroyed = true
					stalledSock.emit('close')
				},
			})
			ipcServer.emit('connection', stalledSock as never)
			stalledSock.emit('data', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}\n'))
			releaseIpc()
			await new Promise((r) => setTimeout(r, 20))
			expect(stalledDestroyed).toBe(true)
		} finally {
			await new Promise<void>((resolve) => ipcServer.close(() => resolve()))
		}

		// HTTP handler: response already ended/destroyed before read, during read, and during rpc.
		const lateClient = {
			transport: {
				tevm: {
					rpc: async () => {
						lateRes.destroyed = true
						return '{"jsonrpc":"2.0","id":1,"result":"0x1"}'
					},
				},
			},
		}
		const lateHandler = createHttpHandler(lateClient as never)
		const endedRes = {
			headersSent: true,
			writableEnded: true,
			destroyed: false,
			setHeader: () => {},
			writeHead: () => endedRes,
			end: () => {},
		}
		await lateHandler({ method: 'POST' } as never, endedRes as never)
		const midReadReq = new EventEmitter()
		const midReadRes = {
			headersSent: false,
			writableEnded: false,
			destroyed: false,
			setHeader: () => {},
			writeHead: () => midReadRes,
			end: () => {},
		}
		const midReadP = lateHandler(Object.assign(midReadReq, { method: 'POST' }) as never, midReadRes as never)
		midReadRes.destroyed = true
		midReadReq.emit('data', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'))
		midReadReq.emit('end')
		await midReadP
		const lateReq = new EventEmitter()
		const lateRes = {
			headersSent: false,
			writableEnded: false,
			destroyed: false,
			setHeader: () => {},
			writeHead: () => lateRes,
			end: () => {},
		}
		const lateP = lateHandler(Object.assign(lateReq, { method: 'POST' }) as never, lateRes as never)
		lateReq.emit('data', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'))
		lateReq.emit('end')
		await lateP

		// createRpcConnection: close during second batch item retires pendingActivations from first item.
		let releaseSecond!: () => void
		const secondGate = new Promise<void>((resolve) => {
			releaseSecond = resolve
		})
		const retiredAfterClose: string[] = []
		const closeBatchConn = createRpcConnection(
			{
				request: async ({ method, params }: { method: string; params?: unknown[] }) => {
					if (method === 'eth_newBlockFilter') return '0xf77'
					if (method === 'eth_uninstallFilter') {
						retiredAfterClose.push(String(params?.[0]))
						return true
					}
					return false
				},
				rpc: async () => {
					await secondGate
					return '[{"jsonrpc":"2.0","id":2,"result":"0x1"}]'
				},
			} as never,
			() => {},
		)
		const batchP = closeBatchConn.rpc(
			JSON.stringify([
				{ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] },
				{ jsonrpc: '2.0', id: 2, method: 'eth_chainId', params: [] },
			]),
		)
		await new Promise((r) => setTimeout(r, 10))
		const closeBatchP = closeBatchConn.close()
		releaseSecond()
		await Promise.all([batchP, closeBatchP])
		expect(retiredAfterClose).toContain('0xf77')

		// pollOneSubscription: inactive mid-poll on logs and newHeads, and null block.
		let active = true
		const emitted: unknown[] = []
		await pollOneSubscription(
			{ request: async () => ['0xa', '0xb'] } as never,
			'0x1',
			{ kind: 'logs', filter: '0xf1' },
			{
				syncCache: { loaded: false },
				isActive: () => {
					const cur = active
					active = false
					return cur
				},
				notify: (_id, res) => emitted.push(res),
			},
		)
		expect(emitted).toEqual(['0xa'])
		await pollOneSubscription(
			{
				request: async ({ method }: { method: string }) =>
					method === 'eth_getFilterChanges' ? ['0xh1', '0xh2'] : null,
			} as never,
			'0x2',
			{ kind: 'newHeads', filter: '0xf2' },
			{ syncCache: { loaded: false }, isActive: () => true, notify: (_id, res) => emitted.push(res) },
		)
		await pollOneSubscription(
			{ request: async () => ({ number: '0x1' }) } as never,
			'0x3',
			{ kind: 'newHeads', filter: '0xf3', pendingHashes: ['0xh3'] },
			{ syncCache: { loaded: false }, isActive: () => false, notify: () => {} },
		)
		let calls = 0
		await pollOneSubscription(
			{ request: async () => ({ number: '0x1' }) } as never,
			'0x4',
			{ kind: 'newHeads', filter: '0xf4', pendingHashes: ['0xh4'] },
			{ syncCache: { loaded: false }, isActive: () => ++calls === 1, notify: () => {} },
		)

		// IPC: data after abort + response after socket destroyed.
		let releaseIpc2!: () => void
		const ipcGate2 = new Promise<void>((resolve) => {
			releaseIpc2 = resolve
		})
		const ipcServer2 = createIpcServer({
			transport: {
				tevm: {
					rpc: async () => {
						await ipcGate2
						return '{"jsonrpc":"2.0","id":1,"result":"0x1"}'
					},
					request: async () => '0x1',
				},
			},
		} as never)
		try {
			const sock = Object.assign(new EventEmitter(), {
				destroyed: false,
				writableLength: 0,
				write: () => {},
				destroy: () => {
					sock.destroyed = true
					sock.emit('close')
				},
			})
			ipcServer2.emit('connection', sock as never)
			sock.emit('data', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}\n'))
			await Promise.resolve()
			sock.destroyed = true
			releaseIpc2()
			await new Promise((r) => setTimeout(r, 15))
			sock.destroy()
			sock.emit('data', Buffer.from('{"jsonrpc":"2.0","id":2,"method":"eth_chainId"}\n'))
		} finally {
			await new Promise<void>((resolve) => ipcServer2.close(() => resolve()))
		}
	})
})
