import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { createMemoryClient } from '@tevm/memory-client'
import { type Hex, keccak256, numberToHex, parseEther } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { afterEach, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { createServer } from './createServer.js'

/** `slot0 += 1; return slot0` */
const COUNTER = '0x5f54600101805f555f5260205ff3'
/** Read before the outage, so the fork already holds it. */
const WARM = '0x0000000000000000000000000000000000001001'
/** First read during the outage, so it needs the upstream. */
const COLD = '0x0000000000000000000000000000000000001002'
const word = (value: number) => numberToHex(value, { size: 32 })

/**
 * The provider runs in its own process because the engine may block this event loop while it reads upstream.
 * Keep two views of the same fixture. Its head (block 6, counters at 999) is past the pinned block (5, at 41),
 * so a read that loses the pin is visible.
 */
const UPSTREAM = `
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createMemoryClient } from '@tevm/memory-client'
// The 0.2 engine exposes direct state edits at the tip only. Keep a sealed
// height-five provider so the fork must request the pinned height to see 41.
const view = async (height, counter) => {
	const client = createMemoryClient({ chainId: 900 })
	for (const address of ['${WARM}', '${COLD}']) {
		await client.tevmSetAccount({ address, balance: 1000n, nonce: 3, deployedBytecode: '${COUNTER}' })
		await client.setStorageAt({ address, index: 0, value: counter })
	}
	await client.tevmMine({ blocks: height })
	return client
}
const pinned = await view(5, '${word(41)}')
const head = await view(6, '${word(999)}')
let mode = 'online'
let port = 0
let server
const listen = async () => {
	server = createServer(async (req, res) => {
		let body = ''
		for await (const chunk of req) body += chunk
		if (mode === 'http-429') return res.writeHead(429).end('slow down')
		const { method, params } = JSON.parse(body)
		const tag = method === 'eth_getBlockByNumber' ? params[0] : params.at(-1)
		const client = tag === '0x5' ? pinned : head
		const error = { code: -32005, message: 'limit exceeded' }
		res.end(mode === 'rpc-error'
			? JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(body).id, error })
			: await client.transport.tevm.rpc(body))
	}).listen(port, '127.0.0.1')
	await once(server, 'listening')
	port = server.address().port
}
process.on('disconnect', () => process.exit())
process.on('message', async (next) => {
	if (mode === 'refused') await listen()
	if (next === 'refused') {
		server.close()
		server.closeAllConnections()
	}
	mode = next
	process.send(port)
})
await listen()
process.send(port)
`

const cleanups: (() => unknown)[] = []
afterEach(async () => {
	for (const close of cleanups.splice(0).reverse()) await close()
})

const startUpstream = async () => {
	const child = spawn(process.execPath, ['--input-type=module', '-e', UPSTREAM], {
		cwd: fileURLToPath(new URL('..', import.meta.url)),
		stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
	})
	const exited = once(child, 'exit')
	cleanups.push(() => {
		child.kill('SIGKILL')
		return exited
	})
	const reply = () =>
		Promise.race([
			once(child, 'message').then(([port]) => port as number),
			exited.then(([code]) => Promise.reject(new Error(`upstream exited with ${code}`))),
		])
	const url = `http://127.0.0.1:${await reply()}`
	const setMode = async (mode: string) => {
		child.send(mode)
		await reply()
	}
	return { url, setMode }
}

const post = async (url: string, body: unknown): Promise<any> => {
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	})
	expect(response.status).toBe(200)
	return response.json()
}

it.each([
	['refuses connections', 'refused'],
	['answers HTTP 429', 'http-429'],
	['answers JSON-RPC rate-limit errors', 'rpc-error'],
])(
	'rolls back a forked transaction and mines it after recovery when the upstream %s',
	async (_, outage) => {
		const upstream = await startUpstream()
		const node = createMemoryClient({ chainId: 901, fork: { url: upstream.url, blockNumber: 5 } })
		cleanups.push(() => node.tevmClose())
		const server = createServer(node).listen(0, '127.0.0.1')
		await once(server, 'listening')
		cleanups.push(() => new Promise((resolve) => server.close(resolve)))
		const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`

		const user = privateKeyToAccount(`0x${'42'.repeat(32)}`)
		const sign = (to: Hex, nonce: number) =>
			user.signTransaction({ chainId: 901, gas: 100_000n, gasPrice: 10_000_000_000n, nonce, to, type: 'legacy' })
		/** Send one HTTP batch and return each entry's result, or its error. */
		const batch = async (...calls: [method: string, ...params: unknown[]][]) => {
			const responses = await post(
				url,
				calls.map(([method, ...params], id) => ({ jsonrpc: '2.0', id, method, params })),
			)
			expect(responses.map(({ id }: { id: number }) => id)).toEqual(calls.map((_, id) => id))
			return responses.map(({ result, error }: { result?: unknown; error?: unknown }) => error ?? result)
		}
		const account = (address: Hex) =>
			batch(
				['eth_getStorageAt', address, '0x0', 'latest'],
				['eth_getBalance', address, 'latest'],
				['eth_getTransactionCount', address, 'latest'],
				['eth_getCode', address, 'latest'],
			)
		const local = () =>
			batch(
				['eth_blockNumber'],
				['eth_getBalance', user.address, 'latest'],
				['eth_getTransactionCount', user.address, 'latest'],
				['eth_getTransactionCount', user.address, 'pending'],
				['txpool_status'],
			)
		const cost = ({ gasUsed, effectiveGasPrice }: { gasUsed: Hex; effectiveGasPrice: Hex }) =>
			BigInt(gasUsed) * BigInt(effectiveGasPrice)
		const empty = { pending: '0x0', queued: '0x0' }

		// Healthy: fund a user, follow heads over WebSocket and mine against forked state.
		await batch(['anvil_setBalance', user.address, numberToHex(parseEther('1'))])
		const socket = new WebSocket(url.replace('http:', 'ws:'))
		cleanups.push(() => socket.terminate())
		const heads: { number: Hex; hash: Hex; parentHash: Hex }[] = []
		await once(socket, 'open')
		const subscribed = once(socket, 'message')
		socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['newHeads'] }))
		expect(JSON.parse((await subscribed)[0].toString())).toEqual({ jsonrpc: '2.0', id: 1, result: '0x1' })
		socket.on('message', (data) => heads.push(JSON.parse(data.toString()).params.result))
		expect(await account(WARM)).toEqual([word(41), '0x3e8', '0x3', COUNTER])
		const [warmHash] = await batch(['eth_sendRawTransaction', await sign(WARM, 0)])
		const [warmReceipt] = await batch(['eth_getTransactionReceipt', warmHash])
		expect(warmReceipt).toMatchObject({ blockNumber: '0x6', status: '0x1' })
		const funds = parseEther('1') - cost(warmReceipt)
		const beforeOutage = ['0x6', numberToHex(funds), '0x1', '0x1', empty]
		expect(await local()).toEqual(beforeOutage)

		await upstream.setMode(outage)

		// Held state still serves. A value that needs the upstream is an error, never a zero or a null.
		const unavailable = { code: -32603, message: 'Internal error' }
		expect(await account(WARM)).toEqual([word(42), '0x3e8', '0x3', COUNTER])
		expect(await account(COLD)).toEqual([unavailable, unavailable, unavailable, unavailable])
		// `@evmts/zevm@0.2.0` reports this as `execution reverted`, so only the failure is asserted.
		expect(await batch(['eth_call', { to: COLD }, 'latest'])).toEqual([
			{ code: expect.any(Number), message: expect.any(String) },
		])
		const transaction = await sign(COLD, 1)
		const hash = keccak256(transaction)
		expect(await batch(['eth_sendRawTransaction', transaction])).toEqual([unavailable])
		expect(await batch(['eth_getTransactionReceipt', hash], ['eth_getTransactionByHash', hash])).toEqual([null, null])
		expect(await local()).toEqual(beforeOutage)

		await upstream.setMode('online')

		// Failures were not cached, reads stay pinned, and the same signed bytes are now accepted.
		expect(await account(COLD)).toEqual([word(41), '0x3e8', '0x3', COUNTER])
		expect(await batch(['eth_call', { to: COLD }, 'latest'])).toEqual([word(42)])
		expect(await batch(['eth_sendRawTransaction', transaction])).toEqual([hash])
		const [receipt] = await batch(['eth_getTransactionReceipt', hash])
		expect(receipt).toMatchObject({ blockNumber: '0x7', status: '0x1' })
		expect(await local()).toEqual(['0x7', numberToHex(funds - cost(receipt)), '0x2', '0x2', empty])
		expect((await account(COLD))[0]).toBe(word(42))

		// The subscription survives and sees one linked chain, without a head for the failed transaction.
		await vi.waitFor(() => expect(heads.at(-1)?.number).toBe('0x7'), { timeout: 5_000 })
		expect(heads.map((head) => head.hash)).toEqual([warmReceipt.blockHash, receipt.blockHash])
		expect(heads[1]?.parentHash).toBe(warmReceipt.blockHash)

		// Local transactions never reach the provider.
		const read = (method: string, params: unknown[]) => post(upstream.url, { jsonrpc: '2.0', id: 1, method, params })
		expect((await read('eth_blockNumber', [])).result).toBe('0x6')
		expect((await read('eth_getStorageAt', [COLD, '0x0', 'latest'])).result).toBe(word(999))
	},
	30_000,
)
