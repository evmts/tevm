import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, it } from 'vitest'
import { createHttpClient } from './createHttpClient.js'

it.each([
	[3, 'execution reverted', true],
	[-32000, 'execution reverted', true],
	[-32015, 'execution reverted: denied', true],
	[-32602, 'execution reverted', false],
	[-32000, 'invalid params: execution reverted', false],
	[-32015, 'transport unavailable', false],
] as const)('classifies HTTP provider error %s (%s) during snapshot simulation', async (code, message, reverted) => {
	const from = '0x0000000000000000000000000000000000000123'
	const data = '0x12345678'
	const methods: string[] = []
	const server = createServer(async (req, res) => {
		let body = ''
		for await (const chunk of req) body += chunk
		const { method, id } = JSON.parse(body)
		methods.push(method)
		const responses: Record<string, unknown> = {
			eth_simulateV1: { error: { code: -32601, message: 'Method not found' } },
			eth_accounts: { result: [from] },
			evm_snapshot: { result: '0x1' },
			eth_call:
				methods.filter((item) => item === 'eth_call').length === 1
					? { error: { code, message, data } }
					: { result: '0x' },
			eth_sendTransaction: { result: `0x${'12'.repeat(32)}` },
			eth_getTransactionReceipt: { result: { status: '0x1', gasUsed: '0x5208', logs: [] } },
			debug_traceTransaction: { result: { type: 'CALL', output: '0x' } },
			evm_revert: { result: true },
		}
		res.setHeader('content-type', 'application/json')
		res.end(JSON.stringify({ jsonrpc: '2.0', id, ...(responses[method] as object) }))
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	try {
		const client = createHttpClient({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}` })
		const result = client.tevmSimulate({
			calls: [
				{ from, to: from },
				{ from, to: from },
			],
			trace: false,
		})
		if (reverted) {
			await expect(result).resolves.toMatchObject({
				success: false,
				calls: [
					{ success: false, error: { message, data } },
					{ success: true, gasUsed: 21000n },
				],
			})
		} else {
			await expect(result).rejects.toMatchObject({ code })
			expect(methods).not.toContain('eth_sendTransaction')
		}
		expect(methods.at(-1)).toBe('evm_revert')
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()))
	}
})
