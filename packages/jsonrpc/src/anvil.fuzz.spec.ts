import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import fc from 'fast-check'
import { createPublicClient, createTestClient, custom, http, RpcError, RpcRequestError } from 'viem'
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
const groups = fc.uniqueArray(ids, { minLength: 4, maxLength: 4 })
const envelope = (id: number | string | null | undefined) => ({
	jsonrpc: '2.0' as const,
	...(id === undefined ? {} : { id }),
})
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
			fc.asyncProperty(groups, amounts, async (group, amount) => {
				const hex = amount.toString(16)
				const word = `0x${hex.padStart(64, '0')}` as const
				await control.setBalance({ address, value: amount })
				await control.setStorageAt({ address, index: 1, value: word })
				const requests = [
					{ ...envelope(group[0]), method: 'eth_getBalance', params: [address, 'latest'] },
					{ ...envelope(group[1]), method: 'eth_getStorageAt', params: [address, slot, 'latest'] },
					{ ...envelope(group[2]), method: 'eth_getTransactionReceipt', params: [unknownHash] },
					{ ...envelope(group[3]), method: 'missing_method', params: [] },
				]
				const responses = await Promise.all(requests.map((request) => reader.request(request)))
				expect(responses).toStrictEqual([
					{ ...envelope(group[0]), method: 'eth_getBalance', result: `0x${hex}` },
					{ ...envelope(group[1]), method: 'eth_getStorageAt', result: word },
					{ ...envelope(group[2]), method: 'eth_getTransactionReceipt', result: null },
					{ ...envelope(group[3]), method: 'missing_method', error: reference.error },
				])
				expect(JSON.parse(JSON.stringify(responses))).toStrictEqual(responses)
			}),
			{
				...options,
				examples: [
					[[0, '', null, undefined], 0n],
					[['', null, undefined, 0], 1n],
					[[null, undefined, 0, ''], (1n << 53n) + 1n],
					[[undefined, 0, '', null], (1n << 256n) - 1n],
				],
			},
		)
	})
})

// Each additional viem client wraps the same real provider failure once.
// Check the concrete chain before comparing the adapter to the SMT boundary.
it('unwraps HTTP errors at depths 31 and 32 but stops at 33', { timeout: 30_000 }, async () => {
	await withAnvil(async (url) => {
		const request = { jsonrpc: '2.0', method: 'missing_method', params: [], id: 0 } as const
		let client: Parameters<typeof createJsonRpcFetcher>[0] = createPublicClient({
			transport: http(url, { retryCount: 0 }),
		})
		for (let depth = 1; depth <= 33; depth++) {
			if (depth >= 31) {
				let cause: unknown = await client.request(request).catch((error: unknown) => error)
				let retained: RpcError | undefined
				let count = 0
				while (count <= depth && cause instanceof RpcError) {
					if (count === 32) retained = cause
					cause = cause.cause
					count++
				}
				expect(count).toBe(depth)
				if (!(cause instanceof RpcRequestError)) throw new Error('Expected an HTTP failure')
				expect(cause.cause).toEqual({ code: -32601, message: 'Method not found' })
				const error = retained ? { code: retained.code, message: retained.message } : cause.cause
				const response = await createJsonRpcFetcher(client).request(request)
				expect(response).toStrictEqual({ jsonrpc: '2.0', method: request.method, id: 0, error })
				expect(JSON.parse(JSON.stringify(response))).toStrictEqual(response)
			}
			client = createPublicClient({ transport: custom(client, { retryCount: 0 }) })
		}
	})
})
