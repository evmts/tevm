import { once } from 'node:events'
import { createServer, IncomingMessage } from 'node:http'
import { type AddressInfo, Socket } from 'node:net'
import { PassThrough } from 'node:stream'
import { expect, it, onTestFinished } from 'vitest'
import type { Client } from './Client.js'
import { createHttpHandler } from './createHttpHandler.js'

const client = {
	transport: { tevm: { rpc: async (json: string) => `{"jsonrpc":"2.0","id":${JSON.parse(json).id},"result":"0x1"}` } },
} as unknown as Client

/** A response double that records what the handler wrote. */
const response = () => {
	const res = {
		status: 0,
		body: undefined as string | undefined,
		setHeader: () => res,
		writeHead: (status: number) => {
			res.status = status
			return res
		},
		end: (body?: string) => {
			res.body = body
			return res
		},
	}
	return res
}

it('serves a framework request object that has a parsed body and no setTimeout or destroy', async () => {
	// Express and Next.js test doubles are plain objects, not sockets-backed IncomingMessages.
	const res = response()
	await createHttpHandler(client)(
		{ method: 'POST', body: { jsonrpc: '2.0', id: 7, method: 'eth_chainId' } } as never,
		res as never,
	)
	expect([res.status, res.body]).toEqual([200, '{"jsonrpc":"2.0","id":7,"result":"0x1"}'])
})

it('still arms the request timeout on a real request stream', async () => {
	const req = Object.assign(new PassThrough(), {
		method: 'POST',
		timeouts: [] as number[],
		setTimeout(ms: number) {
			req.timeouts.push(ms)
			return req
		},
	})
	const res = response()
	const handled = createHttpHandler(client, { requestTimeout: 1234 })(req as never, res as never)
	req.end('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}')
	await handled
	expect(req.timeouts).toEqual([1234])
	expect(res.status).toBe(200)
})

it('answers 500 instead of hanging when the request stream was already consumed', async () => {
	const req = Object.assign(new PassThrough(), { method: 'POST' })
	req.end('{}')
	for await (const _chunk of req) {
		// Discard.
	}
	const res = response()
	await createHttpHandler(client)(req as never, res as never)
	expect(res.status).toBe(500)
})

it.each([0, 5_000])(
	'answers a request that executes longer than requestTimeout (server.timeout %i)',
	async (timeout) => {
		const sockets: Socket[] = []
		const timeouts: (number | undefined)[] = []
		const slow = {
			transport: {
				tevm: {
					rpc: async () => {
						timeouts.push(sockets[0]?.timeout)
						await new Promise((resolve) => setTimeout(resolve, 200))
						return '{"jsonrpc":"2.0","id":1,"result":"0x1"}'
					},
				},
			},
		} as unknown as Client
		const server = createServer(createHttpHandler(slow, { requestTimeout: 40 }))
		server.timeout = timeout
		server.on('connection', (socket) => sockets.push(socket))
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		try {
			const result = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, {
				method: 'POST',
				body: '{"jsonrpc":"2.0","id":1,"method":"evm_mine"}',
			})
			expect(result.status).toBe(200)
			expect(await result.json()).toEqual({ jsonrpc: '2.0', id: 1, result: '0x1' })
			// The server's own idle timeout is back in force while the engine runs.
			expect(timeouts).toEqual([timeout])
		} finally {
			server.closeAllConnections()
			server.close()
		}
	},
)

it.each([
	{ order: 'first, second', reversed: false },
	{ order: 'second, first', reversed: true },
])('restores the idle timeout after both reads on a shared socket complete ($order)', async ({ reversed }) => {
	const socket = new Socket().setTimeout(5_000)
	onTestFinished(() => {
		socket.destroy()
	})
	const handler = createHttpHandler(client, { requestTimeout: 1234 })
	const start = (id: number) => {
		const req = new IncomingMessage(socket)
		req.method = 'POST'
		const res = response()
		const handled = handler(req, res as never)
		return async () => {
			req.push(Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method: 'eth_chainId' })))
			req.complete = true
			req.push(null)
			await handled
			expect([res.status, res.body]).toEqual([200, JSON.stringify({ jsonrpc: '2.0', id, result: '0x1' })])
		}
	}
	const first = start(1)
	const second = start(2)
	const finishEarlier = reversed ? second : first
	const finishLater = reversed ? first : second

	await finishEarlier()
	expect(socket.timeout).toBe(1234)
	await finishLater()
	expect(socket.timeout).toBe(5_000)
})
