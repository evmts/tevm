import { type ChildProcess, fork } from 'node:child_process'
import { once } from 'node:events'
import { createMemoryClient } from '@tevm/memory-client'
import { afterEach, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { createServer } from './createServer.js'

// Seeded by the upstream fixture with balance 42.
const cold = '0x0000000000000000000000000000000000000456'
const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})
const request = (id: number, method: string, params: unknown[] = []) => ({ jsonrpc: '2.0', id, method, params })

it('keeps HTTP and WebSocket sessions usable through a fork upstream outage', async () => {
	const upstream: ChildProcess = fork(new URL('../../node/fixtures/fork-outage-server.cjs', import.meta.url), {
		stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
	})
	cleanups.push(async () => {
		const exited = once(upstream, 'exit')
		upstream.kill('SIGTERM')
		await exited
	})
	const [{ url: upstreamUrl }] = await once(upstream, 'message')
	const setMode = async (mode: string): Promise<number> => {
		const echoed = once(upstream, 'message')
		upstream.send(mode)
		return (await echoed)[0].failed
	}
	const client = createMemoryClient({ fork: { url: upstreamUrl, blockNumber: 1 } })
	cleanups.push(() => client.tevmClose())
	await client.tevmReady()
	const server = createServer(client)
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
	const { port } = server.address() as { port: number }

	const post = async (body: unknown) => {
		const response = await fetch(`http://127.0.0.1:${port}`, { method: 'POST', body: JSON.stringify(body) })
		return { status: response.status, body: await response.json() }
	}
	const socket = new WebSocket(`ws://127.0.0.1:${port}`)
	await once(socket, 'open')
	const heads: unknown[] = []
	const replies = new Map<number, (message: unknown) => void>()
	let onHead = () => {}
	let rejectSession: (error: Error) => void = () => {}
	const sessionClosed = new Promise<never>((_, reject) => {
		rejectSession = reject
	})
	sessionClosed.catch(() => {})
	socket.on('close', (code) => rejectSession(new Error(`WebSocket session closed with ${code}`)))
	socket.on('message', (data) => {
		const message = JSON.parse(data.toString())
		if (message.method === 'eth_subscription') {
			heads.push([message.params.subscription, message.params.result.number])
			onHead()
		} else replies.get(message.id)?.(message)
	})
	const send = (message: ReturnType<typeof request>) => {
		const reply = new Promise((resolve) => replies.set(message.id, resolve))
		socket.send(JSON.stringify(message))
		return Promise.race([reply, sessionClosed])
	}
	const { result: subscription } = (await send(request(1, 'eth_subscribe', ['newHeads']))) as { result: string }
	expect(subscription).toMatch(/^0x/)

	await setMode('http-503')
	const upstreamError = (id: number) => ({
		jsonrpc: '2.0',
		id,
		error: { code: expect.any(Number), message: expect.any(String) },
	})
	// The local engine is alive, so the failure belongs to one request ID. A 503 with a null ID
	// would make every client treat the whole node, and the whole batch, as unavailable.
	expect(await post([request(2, 'eth_chainId'), request(3, 'eth_getBalance', [cold, 'latest'])])).toEqual({
		status: 200,
		body: [{ jsonrpc: '2.0', id: 2, result: '0x7a69' }, upstreamError(3)],
	})
	expect(await send(request(4, 'eth_getBalance', [cold, 'latest']))).toEqual(upstreamError(4))
	expect(await send(request(5, 'eth_blockNumber'))).toEqual({ jsonrpc: '2.0', id: 5, result: '0x1' })

	expect(await setMode('healthy')).toBeGreaterThan(0)
	const balance = { jsonrpc: '2.0', id: 6, result: '0x2a' }
	expect(await post(request(6, 'eth_getBalance', [cold, 'latest']))).toEqual({ status: 200, body: balance })
	expect(await send(request(6, 'eth_getBalance', [cold, 'latest']))).toEqual(balance)
	// The subscription opened before the outage still delivers the next block, exactly once.
	const delivered = new Promise<void>((resolve) => {
		onHead = resolve
	})
	await client.tevmMine()
	await Promise.race([delivered, sessionClosed])
	expect(await send(request(7, 'eth_unsubscribe', [subscription]))).toEqual({ jsonrpc: '2.0', id: 7, result: true })
	expect(heads).toEqual([[subscription, '0x2']])
})
