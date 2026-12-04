import { createMemoryClient, createZevmEngine, NativeRpcError, parseEther, PREFUNDED_ACCOUNTS, toHex } from 'tevm'
import { createHttpClient } from 'tevm/http-client'
import { createServer } from 'tevm/server'
import { parseAbi } from 'viem'
import { describe, expect, it } from 'vitest'

const ANSWER_CREATION_BYTECODE = '0x600a600c600039600a6000f3602a60005260206000f3'
const ANSWER_RUNTIME_BYTECODE = '0x602a60005260206000f3'
const ANSWER_ABI = parseAbi(['function answer() view returns (uint256)'])

describe('TEVM documentation examples', () => {
	it('Quickstart: manual mining, deploy, contract call, and revert handling', async () => {
		const client = createMemoryClient({ mining: { auto: false } })
		try {
			const sender = PREFUNDED_ACCOUNTS[0].address
			const recipient = '0x1111111111111111111111111111111111111111'

			const { txHash } = await client.tevmCall({
				from: sender,
				to: recipient,
				value: parseEther('1'),
				addToMempool: true,
			})
			expect(txHash).toMatch(/^0x[a-f0-9]{64}$/i)

			await client.tevmMine({ blocks: 1 })
			const receipt = await client.getTransactionReceipt({ hash: txHash! })
			const balance = await client.getBalance({ address: recipient })
			expect(receipt.status).toBe('success')
			expect(balance).toBe(parseEther('1'))

			const deployed = await client.tevmDeploy({
				bytecode: ANSWER_CREATION_BYTECODE,
				addToBlockchain: true,
			})
			expect(deployed.createdAddress).toBeDefined()

			const result = await client.tevmContract({
				address: deployed.createdAddress!,
				abi: ANSWER_ABI,
				functionName: 'answer',
			})
			expect(result.data).toBe(42n)

			await expect(client.tevmCall({ code: '0x60006000fd' })).rejects.toSatisfy(
				(error: unknown) => error instanceof NativeRpcError && error.code === 3,
			)
		} finally {
			await client.tevmClose()
		}
	})

	it('State & snapshots: tevmSetAccount, snapshot/revert, and dump/load state', async () => {
		const client = createMemoryClient()
		const target = '0x0000000000000000000000000000000000000123'
		try {
			await client.tevmSetAccount({
				address: target,
				balance: parseEther('25'),
				nonce: 7n,
				deployedBytecode: ANSWER_RUNTIME_BYTECODE,
				storage: { '0x00': toHex(99n) },
			})

			const account = await client.tevmGetAccount({ address: target })
			expect(account.balance).toBe(parseEther('25'))
			expect(account.nonce).toBe(7n)
			expect(account.deployedBytecode).toBe(ANSWER_RUNTIME_BYTECODE)

			const snapId = await client.snapshot()
			await client.tevmDeal({ address: target, amount: parseEther('999') })
			await client.tevmMine({ blocks: 2 })
			expect(await client.getBalance({ address: target })).toBe(parseEther('999'))

			await client.revert({ id: snapId })
			expect(await client.getBalance({ address: target })).toBe(parseEther('25'))

			const stateBlob = await client.tevmDumpState()
			const clone = createMemoryClient()
			try {
				await clone.tevmLoadState(stateBlob)
				expect(await clone.getBalance({ address: target })).toBe(parseEther('25'))
			} finally {
				await clone.tevmClose()
			}
		} finally {
			await client.tevmClose()
		}
	})

	it('Engine API: request(), raw rpc(), events, and structured NativeRpcError', async () => {
		const engine = createZevmEngine({ mining: { auto: false } })
		const seenEvents: string[] = []
		engine.events.on('request', (req) => seenEvents.push(`req:${req.method}`))
		engine.events.on('close', () => seenEvents.push('close'))

		try {
			await engine.ready()
			expect(await engine.request({ method: 'eth_chainId' })).toBe('0x7a69')

			const batchJson = await engine.rpc(
				JSON.stringify([
					{ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber' },
					{ jsonrpc: '2.0', id: 2, method: 'eth_chainId' },
				]),
			)
			expect(JSON.parse(batchJson!)).toHaveLength(2)

			const note = await engine.rpc(JSON.stringify({ jsonrpc: '2.0', method: 'eth_chainId' }))
			expect(note).toBeNull()

			await engine.request({
				method: 'anvil_setCode',
				params: ['0x0000000000000000000000000000000000000123', ANSWER_RUNTIME_BYTECODE],
			})
			expect(
				await engine.request({
					method: 'eth_call',
					params: [{ to: '0x0000000000000000000000000000000000000123' }, 'latest'],
				}),
			).toBe('0x000000000000000000000000000000000000000000000000000000000000002a')

			await expect(engine.request({ method: 'missing_method' })).rejects.toSatisfy(
				(error: unknown) => error instanceof NativeRpcError && error.code === -32601,
			)
		} finally {
			await engine.close()
		}
		expect(seenEvents).toContain('req:eth_chainId')
		expect(seenEvents).toContain('close')
	})

	it('Server & HTTP client: createServer + createHttpClient round trip', async () => {
		const client = createMemoryClient()
		await client.tevmReady()
		const server = createServer(client, {}, { cors: true, maxBatchSize: 50 })
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
		const address = server.address()
		if (!address || typeof address === 'string') {
			throw new Error('Expected TCP server address')
		}

		try {
			const remote = createHttpClient({ url: `http://127.0.0.1:${address.port}` })
			expect(await remote.getBlockNumber()).toBe(0n)
			const acc = await remote.tevm.getAccount({ address: PREFUNDED_ACCOUNTS[0].address })
			expect(acc.balance).toBeGreaterThan(0n)
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()))
			await client.tevmClose()
		}
	})
})
