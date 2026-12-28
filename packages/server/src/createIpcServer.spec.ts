import { once } from 'node:events'
import { createConnection } from 'node:net'
import { expect, it } from 'vitest'
import type { Client } from './Client.js'
import { createIpcServer } from './createIpcServer.js'

it.each([
	{ options: {}, expected: '{"jsonrpc":"2.0","id":1,"result":"0x1"}\n{"jsonrpc":"2.0","id":2,"result":"0x1"}\n' },
	{ options: { allowHalfOpen: false }, expected: '' },
])('drains queued replies after client EOF unless disabled ($options)', async ({ options, expected }) => {
	const inputEnded = Promise.withResolvers<void>()
	const client = {
		transport: {
			tevm: {
				rpc: async (json: string) => {
					await inputEnded.promise
					return `{"jsonrpc":"2.0","id":${JSON.parse(json).id},"result":"0x1"}`
				},
			},
		},
	} as unknown as Client
	const server = createIpcServer(client, options)
	// Let Node process the FIN before the engine completes the first request.
	server.once('connection', (peer) => peer.once('end', () => setImmediate(() => inputEnded.resolve())))
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const socket = createConnection({ host: '127.0.0.1', port: (server.address() as { port: number }).port })
	try {
		let received = ''
		socket.setEncoding('utf8')
		socket.on('data', (chunk) => {
			received += chunk
		})
		const closed = once(socket, 'close')
		socket.end('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}{"jsonrpc":"2.0","id":2,"method":"eth_chainId"}')
		await closed
		expect(received).toBe(expected)
	} finally {
		socket.destroy()
		await new Promise<void>((resolve) => server.close(() => resolve()))
	}
})
