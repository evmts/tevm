import { describe, expect, it } from 'vitest'
import { resolveEngineOptions } from './resolveEngineOptions.js'

describe('resolveEngineOptions', () => {
	it('sends no hardfork or post-quantum fields to backends by default', () => {
		expect(resolveEngineOptions({})).toEqual({
			chainId: undefined,
			postQuantum: { hardfork: 'auto', enableEip8141: false, enablePqPrecompiles: false },
			nativeConfig: {},
			wasmOptions: {},
		})
		expect(resolveEngineOptions({ common: { id: 7 } })).toMatchObject({
			chainId: 7,
			nativeConfig: { chain_id: 7 },
			wasmOptions: { chainId: 7 },
		})
	})

	it.each([{}, { enableEip8141: false }, { enablePqPrecompiles: true }])(
		'preserves the automatic hardfork with postQuantum %j',
		(postQuantum) => {
			const resolved = resolveEngineOptions({ chainId: 1, postQuantum })
			expect(resolved.postQuantum.hardfork).toBe('auto')
			expect(resolved.nativeConfig).not.toHaveProperty('hardfork')
			expect(resolved.wasmOptions).not.toHaveProperty('hardfork')
		},
	)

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

	it('forwards persistent full-client flat_lsm options to nativeConfig', () => {
		const resolved = resolveEngineOptions({
			chainId: 1,
			datadir: '/tmp/zevm-full',
			storageEngine: 'flat_lsm',
			cacheMb: 512,
			historyRetention: 10064,
			era1Dir: '/tmp/era1',
			genesisAllocPath: '/tmp/genesis.json',
			allowEngineMethods: true,
		})
		expect(resolved.nativeConfig).toEqual({
			chain_id: 1,
			datadir: '/tmp/zevm-full',
			storage_engine: 'flat_lsm',
			cache_mb: 512,
			history_retention: 10064,
			era1_dir: '/tmp/era1',
			genesis_alloc_path: '/tmp/genesis.json',
			allow_engine_methods: true,
		})
	})

	it('preserves explicit zero and false while omitting unset native fields', () => {
		const options = { historyRetention: 0, allowEngineMethods: false }
		const resolved = resolveEngineOptions({ ...options, wasm: false })
		expect(resolved.nativeConfig).toStrictEqual({ history_retention: 0, allow_engine_methods: false })
		expect(resolved.wasmOptions).toStrictEqual({})
		expect(resolveEngineOptions({ wasm: true }).nativeConfig).toStrictEqual({})
	})

	it.each([
		{ datadir: '/tmp/data' },
		{ storageEngine: 'legacy_disk' as const },
		{ cacheMb: 16 },
		{ historyRetention: 0 },
		{ era1Dir: '/tmp/era1' },
		{ genesisAllocPath: '/tmp/alloc.json' },
		{ allowEngineMethods: false },
	])('rejects %j with explicit WASM', (options) => {
		expect(() => resolveEngineOptions({ ...options, wasm: new Uint8Array([0]) })).toThrow(
			new TypeError('full-client disk storage options require the native backend and cannot be used with wasm'),
		)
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
		[{ datadir: '' }, 'datadir must be a non-empty string'],
		[{ storageEngine: 'rocksdb' }, "storageEngine must be 'flat_lsm' or 'legacy_disk'"],
		[{ cacheMb: 8 }, 'cacheMb must be a safe integer >= 16'],
		[{ historyRetention: -1 }, 'historyRetention must be an unsigned safe integer'],
		[{ allowEngineMethods: 'yes' }, 'allowEngineMethods must be a boolean'],
		[{ datadir: '/tmp/x', wasm: true }, 'full-client disk storage options require the native backend'],
		[{ historyRetention: 64, wasm: true }, 'full-client disk storage options require the native backend'],
		[{ allowEngineMethods: true, wasm: true }, 'full-client disk storage options require the native backend'],
		[{ mining: null }, 'mining must be an options object'],
		[{ mining: { auto: 'yes' } }, 'mining.auto must be a boolean'],
		[{ fork: null }, 'fork must be an options object'],
		[{ fork: { url: '   ' } }, 'fork.url must be a non-empty string'],
		[null, 'engine options must be an object'],
		[[], 'engine options must be an object'],
	])('rejects %j', (options, message) => {
		expect(() => resolveEngineOptions(options as never)).toThrow(new TypeError(message).message)
	})
})
