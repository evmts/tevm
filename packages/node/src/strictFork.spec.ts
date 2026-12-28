import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { configureEngine } from './configureEngine.js'
import { createZevmEngine } from './createZevmEngine.js'
import { NativeRpcError } from './NativeRpcError.js'
import type { EngineRequest, JsonValue, ZevmEngineOptions } from './ZevmEngine.js'
import type { ZevmWasmOptions } from './ZevmWasmOptions.js'

const url = 'https://upstream.example/'
const blockHash = `0x${'Ab'.repeat(32)}`
const fork = { url, blockHash, blockNumber: 0, cacheDir: 'fork-cache' }
const verified = { enabled: true, follow: false, blockNumber: '0x0', blockHash: blockHash.toLowerCase() }

const backendWith = (info: JsonValue) => {
	const seen: string[] = []
	const rpc = (json: string) => {
		const { method, id } = JSON.parse(json)
		seen.push(method)
		const result = method === 'zevm_nodeInfo' ? info : '0x1'
		return JSON.stringify({ jsonrpc: '2.0', id, result })
	}
	return { seen, rpc, close: vi.fn() }
}

describe('hash-pinned forks', () => {
	it('sends the exact pin before mining setup and accepts canonicalized hex at height zero', async () => {
		expectTypeOf<ZevmEngineOptions['fork']>().toEqualTypeOf<ZevmWasmOptions['fork']>()
		const seen: EngineRequest[] = []
		await configureEngine(
			async (request) => {
				seen.push(request)
				return request.method === 'zevm_nodeInfo' ? { fork: verified } : true
			},
			{ fork, mining: { auto: false } },
			undefined,
		)
		expect(seen).toEqual([
			{
				method: 'anvil_reset',
				params: [{ forking: { jsonRpcUrl: url, blockHash, blockNumber: 0, cacheDir: 'fork-cache' } }],
			},
			{ method: 'zevm_nodeInfo' },
			{ method: 'evm_setAutomine', params: [false] },
		])
		expect(JSON.parse(JSON.stringify(seen))).toEqual(seen)
	})

	it('never retries a rejected pin by height, even with cacheDir', async () => {
		const cause = new NativeRpcError({ code: -32602, message: 'Invalid params' })
		const execute = vi.fn(async () => {
			throw cause
		})
		await expect(configureEngine(execute, { fork }, undefined)).rejects.toMatchObject({
			message: expect.stringContaining('fork.blockHash'),
			cause,
		})
		expect(execute).toHaveBeenCalledTimes(1)
	})

	it('preserves the engine error when the requested block is unavailable', async () => {
		const missing = new NativeRpcError({ code: -32016, message: 'ForkBlockUnavailable' })
		const execute = vi.fn(async ({ method }: EngineRequest) => {
			if (method === 'zevm_nodeInfo') throw missing
			return true
		})
		await expect(configureEngine(execute, { fork }, undefined)).rejects.toBe(missing)
		expect(execute).toHaveBeenCalledTimes(2)
	})

	it.each([
		null,
		{},
		{ fork: { enabled: true, blockNumber: '0x0' } },
		{ fork: { ...verified, enabled: false } },
		{ fork: { ...verified, follow: true } },
		{ fork: { ...verified, blockHash: `0x${'11'.repeat(32)}` } },
		{ fork: { ...verified, blockNumber: '0x1' } },
		{ fork: { ...verified, blockNumber: '0x' } },
	])('rejects unconfirmed metadata %j without resetting or reading caller state', async (info) => {
		const backend = backendWith(info)
		const engine = createZevmEngine({ backend, fork })
		const expected = { code: -32016, message: expect.stringContaining('ForkBlockUnavailable') }
		await expect(engine.ready()).rejects.toMatchObject(expected)
		await expect(engine.request({ method: 'eth_getBalance' })).rejects.toMatchObject(expected)
		expect(backend.seen).toEqual(['zevm_nodeInfo'])
		await engine.close()
		expect(backend.close).toHaveBeenCalledTimes(1)
	})

	it.each(['inherited', 'non-enumerable'])('preserves the %s backend when capturing a fork', async (kind) => {
		const backend = backendWith({ fork: verified })
		const options: ZevmEngineOptions =
			kind === 'inherited' ? Object.create({ backend }) : Object.defineProperty({}, 'backend', { value: backend })
		options.fork = { url: 'not a URL', blockHash }
		const engine = createZevmEngine(options)
		try {
			await engine.ready()
			expect(backend.seen).toEqual(['zevm_nodeInfo'])
		} finally {
			await engine.close()
		}
		expect(backend.close).toHaveBeenCalledTimes(1)
	})

	it('checks every injected fork before releasing queued work, even when the backend is not enumerable', async () => {
		let seed = 0x5a4e7db7
		for (let trial = 0; trial < 96; trial++) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			const height = (seed >>> 8) % 1_000_000
			const mode = trial % 4
			const valid = mode === 0
			const info = { ...verified, blockNumber: `0x${(height + Number(mode === 1)).toString(16)}` }
			if (mode === 2) info.blockHash = `0x${'11'.repeat(32)}`
			if (mode === 3) info.follow = true
			const backend = backendWith({ fork: info })
			const descriptor = { value: backend, enumerable: (trial & 4) !== 0 }
			const holder = Object.defineProperty({}, 'backend', descriptor)
			const options: ZevmEngineOptions = (trial & 8) === 0 ? holder : Object.create(holder)
			Object.defineProperty(options, 'unused', {
				enumerable: true,
				get() {
					throw new Error('unexpected read of unused option')
				},
			})
			const pin = { url, blockHash, blockNumber: height }
			options.fork = pin
			const engine = createZevmEngine(options)
			pin.blockNumber++
			try {
				const queued = engine.request({ method: 'eth_chainId' })
				if (valid) {
					expect(await queued).toBe('0x1')
					expect(backend.seen).toEqual(['zevm_nodeInfo', 'eth_chainId'])
				} else {
					await expect(queued).rejects.toMatchObject({ code: -32016 })
					await expect(engine.ready()).rejects.toMatchObject({ code: -32016 })
					expect(backend.seen).toEqual(['zevm_nodeInfo'])
				}
			} finally {
				await engine.close()
			}
			expect(backend.close).toHaveBeenCalledTimes(1)
		}
	})

	it('does not evaluate unrelated options while capturing a fork', async () => {
		const backend = backendWith({ fork: verified })
		const options = {
			backend,
			fork,
			get unrelated() {
				throw new Error('unrelated getter')
			},
		}
		const engine = createZevmEngine(options)
		try {
			await engine.ready()
			expect(backend.seen).toEqual(['zevm_nodeInfo'])
		} finally {
			await engine.close()
		}
	})

	it('accepts an already pinned backend and captures the pin before asynchronous initialization', async () => {
		const backend = backendWith({ fork: verified })
		const options = { backend, fork: { url, blockHash } }
		const engine = createZevmEngine(options)
		options.fork.blockHash = `0x${'11'.repeat(32)}`
		try {
			expect(await engine.request({ method: 'eth_chainId' })).toBe('0x1')
			expect(backend.seen).toEqual(['zevm_nodeInfo', 'eth_chainId'])
		} finally {
			await engine.close()
		}
	})

	it.each([null, 1, '', `0X${'00'.repeat(32)}`, blockHash.slice(0, -1), `${blockHash}0`, `0x${'xz'.repeat(32)}`])(
		'rejects an invalid block hash %j before touching an injected backend',
		(value) => {
			const backend = backendWith(null)
			expect(() => createZevmEngine({ backend, fork: { url, blockHash: value as string } })).toThrow('fork.blockHash')
			expect(backend.seen).toEqual([])
			expect(backend.close).not.toHaveBeenCalled()
		},
	)
})
