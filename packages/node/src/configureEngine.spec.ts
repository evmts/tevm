import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { configureEngine } from './configureEngine.js'
import { createZevmEngine } from './createZevmEngine.js'
import type { EngineRequest, JsonValue } from './ZevmEngine.js'

const { version: zevmVersion } = createRequire(import.meta.url)('@evmts/zevm/package.json')

const recorder = () => {
	const sent: EngineRequest[] = []
	const execute = async (request: EngineRequest): Promise<JsonValue> => {
		sent.push(request)
		return null
	}
	return { sent, execute }
}

describe('configureEngine', () => {
	it('sends cacheDir in anvil_reset only when it is set', async () => {
		const plain = recorder()
		await configureEngine(plain.execute, { fork: { url: 'http://upstream', blockNumber: 3 } }, undefined)
		expect(plain.sent).toEqual([
			{ method: 'anvil_reset', params: [{ forking: { jsonRpcUrl: 'http://upstream', blockNumber: 3 } }] },
		])
		const cached = recorder()
		await configureEngine(cached.execute, { fork: { url: 'http://upstream', cacheDir: '/tmp/fork' } }, undefined)
		expect(cached.sent).toEqual([
			{ method: 'anvil_reset', params: [{ forking: { jsonRpcUrl: 'http://upstream', cacheDir: '/tmp/fork' } }] },
		])
	})

	it('forwards fork.cacheDir from engine options to the backend', async () => {
		const methods: unknown[] = []
		const engine = createZevmEngine({
			backend: {
				rpc: (json) => {
					const request = JSON.parse(json)
					methods.push({ method: request.method, params: request.params })
					return JSON.stringify({ jsonrpc: '2.0', id: request.id, result: null })
				},
				close: () => {},
			},
			fork: { url: 'http://upstream', cacheDir: '.tevm/fork-cache' },
		})
		await engine.ready()
		expect(methods).toEqual([
			{
				method: 'anvil_reset',
				params: [{ forking: { jsonRpcUrl: 'http://upstream', cacheDir: '.tevm/fork-cache' } }],
			},
		])
		await engine.close()
	})

	it.each([true, false])('reports invalid fork parameters with cacheDir set to %s', async (useCache) => {
		const close = vi.fn()
		const fork = { url: 'http://upstream', ...(useCache ? { cacheDir: '.tevm/fork-cache' } : {}) }
		const engine = createZevmEngine({
			backend: {
				rpc: (json) =>
					JSON.stringify({
						jsonrpc: '2.0',
						id: JSON.parse(json).id,
						error: { code: -32602, message: 'Invalid params' },
					}),
				close,
			},
			fork,
		})
		if (useCache) {
			await expect(engine.ready()).rejects.toMatchObject({
				message: expect.stringContaining('fork.cacheDir requires @evmts/zevm >= 0.2.0'),
				cause: expect.objectContaining({ code: -32602, message: expect.stringContaining('Invalid params') }),
			})
		} else {
			await expect(engine.ready()).rejects.toMatchObject({
				code: -32602,
				message: expect.stringContaining('Invalid params'),
			})
		}
		expect(close).toHaveBeenCalledTimes(1)
		await engine.close()
	})

	it.runIf(zevmVersion === '0.1.0')('explains the installed native addon rejecting cacheDir', async () => {
		const engine = createZevmEngine({
			fork: { url: 'http://127.0.0.1:1', blockNumber: 1, cacheDir: '.tevm/fork-cache' },
		})
		const expectedError = {
			message: expect.stringContaining('fork.cacheDir requires @evmts/zevm >= 0.2.0'),
			cause: expect.objectContaining({ code: -32602 }),
		}
		try {
			await expect(engine.ready()).rejects.toMatchObject(expectedError)
			await expect(engine.request({ method: 'eth_chainId' })).rejects.toMatchObject(expectedError)
		} finally {
			await engine.close()
		}
	})
})

it('skips anvil_reset but still configures mining when the fork is already handled', async () => {
	const handled = recorder()
	await configureEngine(
		handled.execute,
		{ fork: { url: 'http://upstream', blockNumber: 3 }, mining: { auto: false, interval: 5 } },
		undefined,
		true,
	)
	expect(handled.sent).toEqual([
		{ method: 'evm_setAutomine', params: [false] },
		{ method: 'evm_setIntervalMining', params: [5] },
	])
})

it('preserves block zero when a fork cache directory is set', async () => {
	const cached = recorder()
	await configureEngine(
		cached.execute,
		{ fork: { url: 'http://upstream', blockNumber: 0, cacheDir: '/tmp/fork' } },
		undefined,
	)
	expect(cached.sent).toEqual([
		{
			method: 'anvil_reset',
			params: [{ forking: { jsonRpcUrl: 'http://upstream', blockNumber: 0, cacheDir: '/tmp/fork' } }],
		},
	])
})
