import { once } from 'node:events'
import { createServer as createRawHttpServer } from 'node:http'
import { createMemoryClient } from '@tevm/memory-client'
import { createServer } from '@tevm/server'
import { parseAbi } from 'viem'
import { expect, it } from 'vitest'
import { createHttpClient } from './createHttpClient.js'

it('executes native calls and account/state helpers through a real HTTP server', async () => {
	const local = createMemoryClient()
	const server = createServer(local)
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const client = createHttpClient({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}` })
	try {
		expect(await client.getChainId()).toBe(31337)
		const address = '0x0000000000000000000000000000000000000123'
		await client.tevm.setAccount({ address, balance: 42n, deployedBytecode: '0x602a60005260206000f3' })
		expect(await client.getBalance({ address })).toBe(42n)
		expect((await client.tevm.getAccount({ address })).balance).toBe(42n)
		expect(
			(
				await client.tevm.contract({
					address,
					abi: parseAbi(['function answer() view returns (uint256)']),
					functionName: 'answer',
				})
			).data,
		).toBe(42n)
		const state = await client.tevm.dumpState()
		await client.tevm.deal({ address, amount: 99n })
		await client.tevm.loadState(state)
		expect(await client.getBalance({ address })).toBe(42n)
		await client.tevm.mine()
		expect(await client.getBlockNumber()).toBe(1n)
		await expect(client.request({ method: 'missing' as never })).rejects.toThrow('Method not found')
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()))
		await local.tevmClose()
	}
})

it('reports the mined height immediately after an earlier height read', async () => {
	const local = createMemoryClient()
	const server = createServer(local)
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const client = createHttpClient({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}` })
	try {
		expect(await client.getBlockNumber()).toBe(0n)
		await client.tevm.mine({ blocks: 2 })
		expect(await client.request({ method: 'eth_blockNumber' })).toBe('0x2')
		expect(await client.getBlockNumber()).toBe(2n)
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()))
		await local.tevmClose()
	}
})

it('supports custom client name, raw calls, and contract deployment', async () => {
	const local = createMemoryClient()
	const server = createServer(local)
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const client = createHttpClient({
		url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
		name: 'Custom TEVM Client',
	})
	try {
		expect(client.name).toBe('Custom TEVM Client')
		const initcode = '0x600a600c600039600a6000f3602a60005260206000f3'
		const deployed = await client.tevm.deploy({ bytecode: initcode })
		expect(deployed.createdAddress).toMatch(/^0x[0-9a-f]{40}$/i)
		const callResult = await client.tevm.call({ to: deployed.createdAddress! })
		expect(callResult.rawData).toMatch(/2a$/)
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()))
		await local.tevmClose()
	}
})

it('surfaces HTTP 413, 503, non-JSON, and connection-refused transport failures', async () => {
	let mode: '413' | '503' | 'text' = '413'
	const rawServer = createRawHttpServer((_req, res) => {
		if (mode === '413') return void res.writeHead(413, { Connection: 'close' }).end()
		if (mode === '503')
			return void res
				.writeHead(503, { 'Content-Type': 'application/json' })
				.end('{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"Native engine unavailable"}}')
		res.writeHead(200, { 'Content-Type': 'text/plain' }).end('not-json')
	})
	rawServer.listen(0, '127.0.0.1')
	await once(rawServer, 'listening')
	const port = (rawServer.address() as { port: number }).port
	const client = createHttpClient({ url: `http://127.0.0.1:${port}` })
	try {
		mode = '413'
		await expect(client.getChainId()).rejects.toThrow(/413|HTTP/)
		mode = '503'
		await expect(client.getChainId()).rejects.toThrow(/503|Native engine unavailable|HTTP/)
		mode = 'text'
		await expect(client.getChainId()).rejects.toThrow()
	} finally {
		await new Promise<void>((resolve) => rawServer.close(() => resolve()))
	}
	await expect(client.getChainId()).rejects.toThrow()
})
