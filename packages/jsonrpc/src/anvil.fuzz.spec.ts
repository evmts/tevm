import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import fc from 'fast-check'
import { createPublicClient, createTestClient, http } from 'viem'
import { expect, it } from 'vitest'
import { createJsonRpcFetcher } from './createJsonRpcFetcher.js'

// The workspace puts the mise.toml version of Anvil on PATH. Run a real
// loopback chain with no prefunded accounts and let the OS allocate its port.
async function withAnvil(check: (url: string) => Promise<void>) {
	const server = spawn('anvil', ['--host', '127.0.0.1', '--port', '0', '--accounts', '0'], {
		env: { PATH: process.env['PATH'] },
		stdio: ['ignore', 'pipe', 'ignore'],
	})
	const closed = once(server, 'close')
	const lines = createInterface({ input: server.stdout })
	try {
		const ready = new Promise<string>((resolve) => {
			lines.on('line', (line) => {
				const listener = line.match(/Listening on (127\.0\.0\.1:\d+)/)
				if (listener) resolve(`http://${listener[1]}`)
			})
		})
		const url = await Promise.race([
			ready,
			closed.then(([code]) => {
				throw new Error(`Anvil exited before listening (code ${code})`)
			}),
			new Promise<never>((_, reject) =>
				AbortSignal.timeout(10_000).addEventListener('abort', () => reject(new Error('Anvil startup timed out'))),
			),
		])
		await check(url)
	} finally {
		lines.close()
		server.kill('SIGKILL')
		await closed
	}
}

const address = '0x000000000000000000000000000000000000beef'
const slot = `0x${'0'.repeat(63)}1` as const
const unknownHash = `0x${'0'.repeat(64)}`
const options = {
	seed: Number(process.env['FUZZ_SEED'] ?? 20261227),
	numRuns: Number(process.env['FUZZ_RUNS'] ?? 32),
}
const ids = fc.oneof(fc.integer(), fc.string(), fc.constantFrom(null, 0, '', undefined))
const amounts = fc.bigInt({ min: 0n, max: (1n << 256n) - 1n })

it('preserves concurrent quantity, data, null and error envelopes against Anvil', { timeout: 60_000 }, async () => {
	expect(Number.isSafeInteger(options.seed)).toBe(true)
	expect(Number.isSafeInteger(options.numRuns) && options.numRuns > 0).toBe(true)
	await withAnvil(async (url) => {
		const control = createTestClient({ mode: 'anvil', transport: http(url, { retryCount: 0 }) })
		const reader = createJsonRpcFetcher(createPublicClient({ transport: http(url, { retryCount: 0 }) }))
		// Compare with Anvil's own error text before viem wraps the failure.
		const wire = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'missing_method', params: [] }),
		})
		const reference = (await wire.json()) as { error: { code: number; message: string } }
		expect(reference).toStrictEqual({
			jsonrpc: '2.0',
			id: 1,
			error: { code: -32601, message: expect.any(String) },
		})
		await fc.assert(
			fc.asyncProperty(ids, amounts, async (id, amount) => {
				const hex = amount.toString(16)
				const word = `0x${hex.padStart(64, '0')}` as const
				await control.setBalance({ address, value: amount })
				await control.setStorageAt({ address, index: 1, value: word })
				const base = { jsonrpc: '2.0' as const, ...(id === undefined ? {} : { id }) }
				const requests = [
					{ ...base, method: 'eth_getBalance', params: [address, 'latest'] },
					{ ...base, method: 'eth_getStorageAt', params: [address, slot, 'latest'] },
					{ ...base, method: 'eth_getTransactionReceipt', params: [unknownHash] },
					{ ...base, method: 'missing_method', params: [] },
				]
				const responses = await Promise.all(requests.map((request) => reader.request(request)))
				expect(responses).toStrictEqual([
					{ ...base, method: 'eth_getBalance', result: `0x${hex}` },
					{ ...base, method: 'eth_getStorageAt', result: word },
					{ ...base, method: 'eth_getTransactionReceipt', result: null },
					{ ...base, method: 'missing_method', error: reference.error },
				])
				expect(JSON.parse(JSON.stringify(responses))).toStrictEqual(responses)
			}),
			{
				...options,
				examples: [
					[0, 0n],
					['', 1n],
					[null, (1n << 53n) + 1n],
					[undefined, (1n << 256n) - 1n],
				],
			},
		)
	})
})
