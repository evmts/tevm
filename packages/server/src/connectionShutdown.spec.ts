import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { createIpcServer } from './createIpcServer.js'
import { createWebSocketServer } from './createWebSocketServer.js'

it('does not write a response to a socket whose writable side has ended', async () => {
	const answer = Promise.withResolvers<string>()
	const rpc = vi.fn(() => answer.promise)
	const server = createIpcServer({ transport: { tevm: { rpc, request: async () => null } } } as never)
	const write = vi.fn()
	const socket = Object.assign(new EventEmitter(), {
		destroyed: false,
		writableEnded: false,
		writableLength: 0,
		write,
		destroy: () => {
			socket.destroyed = true
			socket.emit('close')
		},
	})
	try {
		server.emit('connection', socket as never)
		socket.emit('data', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}\n'))
		await vi.waitFor(() => expect(rpc).toHaveBeenCalledOnce())
		socket.writableEnded = true
		answer.resolve('{"jsonrpc":"2.0","id":1,"result":"0x1"}')
		await new Promise((resolve) => setImmediate(resolve))
		expect(write).not.toHaveBeenCalled()
	} finally {
		socket.destroy()
		await new Promise<void>((resolve) => server.close(() => resolve()))
	}
})

it('reports a WebSocket server closed only after the requests of its sockets finish', async () => {
	const answer = Promise.withResolvers<string>()
	const rpc = vi.fn(() => answer.promise)
	const wss = createWebSocketServer(
		{ transport: { tevm: { rpc, request: async () => null } } } as never,
		createServer(),
	)
	const socket = Object.assign(new EventEmitter(), {
		readyState: WebSocket.OPEN,
		bufferedAmount: 0,
		send: vi.fn(),
		close: vi.fn(),
		terminate: vi.fn(),
	})
	wss.emit('connection', socket as never, {} as never)
	socket.emit('message', Buffer.from('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'))
	await vi.waitFor(() => expect(rpc).toHaveBeenCalledOnce())
	socket.emit('close')
	const closed = vi.fn()
	wss.close(closed)
	await new Promise((resolve) => setTimeout(resolve, 20))
	expect(closed).not.toHaveBeenCalled()
	answer.resolve('{"jsonrpc":"2.0","id":1,"result":"0x1"}')
	await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce())
	expect(socket.send).not.toHaveBeenCalled()
})
