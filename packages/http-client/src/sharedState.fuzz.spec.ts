import { once } from 'node:events'
import { createMemoryClient } from '@tevm/memory-client'
import { createServer } from '@tevm/server'
import { expect, it } from 'vitest'
import { createHttpClient } from './createHttpClient.js'

const seed = Number(process.env['FUZZ_SEED'] ?? 20261227)
const address = '0x0000000000000000000000000000000000000123'
const slot = '0x0000000000000000000000000000000000000000000000000000000000000011'
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}` as const

function amounts() {
	let next = seed
	const values = [0n, 1n, 255n, 256n, (1n << 53n) + 1n, (1n << 256n) - 1n]
	for (let i = 0; i < 10; i++) {
		let n = 0n
		for (let j = 0; j < 8; j++) {
			next = (Math.imul(next, 1664525) + 1013904223) >>> 0
			n = (n << 32n) | BigInt(next)
		}
		values.push(n)
	}
	return values
}

async function checkWire(url: string, amount: bigint, height: bigint) {
	const batch = [
		{ method: 'eth_getStorageAt', params: [address, slot, 'latest'] },
		{ method: 'eth_getBalance', params: [address, 'latest'] },
		{ method: 'eth_blockNumber', params: [] },
	].map((entry, id) => ({ jsonrpc: '2.0', id, ...entry }))
	const response = await fetch(url, { method: 'POST', body: JSON.stringify(batch) })
	expect(response.status).toBe(200)
	const results = (await response.json()) as { id: number }[]
	results.sort((a, b) => a.id - b.id)
	expect(results).toStrictEqual([
		{ jsonrpc: '2.0', id: 0, result: word(amount) },
		{ jsonrpc: '2.0', id: 1, result: `0x${amount.toString(16)}` },
		{ jsonrpc: '2.0', id: 2, result: `0x${height.toString(16)}` },
	])
	expect(JSON.parse(JSON.stringify(results))).toStrictEqual(results)
}

async function withServer(check: (url: string, local: ReturnType<typeof createMemoryClient>) => Promise<void>) {
	const local = createMemoryClient()
	try {
		const server = createServer(local)
		try {
			server.listen(0, '127.0.0.1')
			await once(server, 'listening', { signal: AbortSignal.timeout(10_000) })
			await check(`http://127.0.0.1:${(server.address() as { port: number }).port}`, local)
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()))
		}
	} finally {
		await local.tevmClose()
	}
}

it(`keeps independent HTTP readers in sync with mining (seed ${seed})`, { timeout: 30_000 }, async () => {
	expect(Number.isSafeInteger(seed)).toBe(true)
	await withServer(async (url, local) => {
		const writer = createHttpClient({ url })
		const reader = createHttpClient({ url })
		let height = 0n
		for (const [step, amount] of amounts().entries()) {
			const encoded = step % 2 ? word(amount) : (`0x${amount.toString(16)}` as const)
			const key = step % 2 ? '0x11' : slot
			await writer.tevm.setAccount({ address, balance: amount, storage: { [key]: encoded } })
			const blocks = (step % 3) + 1
			await writer.tevm.mine({ blocks })
			height += BigInt(blocks)
			await Promise.all([
				expect(reader.getBalance({ address })).resolves.toBe(amount),
				expect(reader.getStorageAt({ address, slot })).resolves.toBe(word(amount)),
				expect(reader.getBlockNumber()).resolves.toBe(height),
				expect(local.getBalance({ address })).resolves.toBe(amount),
				checkWire(url, amount, height),
			])
		}
	})
})
