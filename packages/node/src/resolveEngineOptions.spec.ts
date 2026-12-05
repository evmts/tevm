import { describe, expect, it } from 'vitest'
import { resolveEngineOptions } from './resolveEngineOptions.js'

describe('resolveEngineOptions', () => {
	it('sends no hardfork or post-quantum fields to backends by default', () => {
		expect(resolveEngineOptions({})).toEqual({
			chainId: undefined,
			postQuantum: { hardfork: 'osaka', enableEip8141: false, enablePqPrecompiles: false },
			nativeConfig: {},
			wasmOptions: {},
		})
		expect(resolveEngineOptions({ common: { id: 7 } })).toMatchObject({
			chainId: 7,
			nativeConfig: { chain_id: 7 },
			wasmOptions: { chainId: 7 },
		})
	})

	it('forwards explicit hardfork, post-quantum, wasm bytes, fork and fetch', () => {
		const wasm = new Uint8Array([0])
		const fetch = (() => {}) as unknown as typeof globalThis.fetch
		const fork = { url: 'http://upstream', blockNumber: 0, cacheDir: '/tmp/fork' }
		const resolved = resolveEngineOptions({ chainId: 1, hardfork: 'hegota', wasm, fork, fetch })
		expect(Object.isFrozen(resolved.postQuantum)).toBe(true)
		expect(resolved.nativeConfig).toEqual({
			chain_id: 1,
			hardfork: 'hegota',
			enable_eip8141: true,
			enable_pq_precompiles: false,
		})
		expect(resolved.wasmOptions).toEqual({
			chainId: 1,
			wasm,
			fork,
			fetch,
			hardfork: 'hegota',
			postQuantum: { enableEip8141: true, enablePqPrecompiles: false },
		})
		expect(resolveEngineOptions({ wasm: true }).wasmOptions).toEqual({})
		expect(resolveEngineOptions({ wasm: false }).wasmOptions).toEqual({})
	})

	it.each([
		[{ chainId: -1 }, 'chainId must be an unsigned safe integer'],
		[{ chainId: 1, common: { id: 2 } }, 'conflicts with common.id'],
		[{ consoleLog: 'yes' }, 'consoleLog must be a boolean or a function'],
		[{ fetch: 'https://x' }, 'fetch must be a function'],
		[{ fork: { url: 'http://x', cacheDir: '' } }, 'fork.cacheDir must be a non-empty string'],
		[{ fork: { url: 'http://x', cacheDir: 1 } }, 'fork.cacheDir must be a non-empty string'],
		[{ hardfork: ' ' }, 'hardfork must be a non-empty string'],
		[{ postQuantum: [] }, 'postQuantum must be an options object'],
		[{ postQuantum: { enablePqPrecompiles: 1 } }, 'postQuantum.enablePqPrecompiles must be a boolean'],
	])('rejects %j', (options, message) => {
		expect(() => resolveEngineOptions(options as never)).toThrow(new TypeError(message).message)
	})
})
