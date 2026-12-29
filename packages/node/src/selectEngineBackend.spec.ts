import { beforeEach, describe, expect, it, vi } from 'vitest'

const control = vi.hoisted(() => ({
	nodeModule: undefined as unknown,
	NativeNode: undefined as unknown,
	server: true,
	importFails: false,
	wasmCalls: [] as unknown[],
}))

vi.mock('./createWasmBackend.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('./createWasmBackend.js')>()),
	createWasmBackend: async (options: unknown) => {
		control.wasmCalls.push(options)
		return { rpc: () => null, close: () => {} }
	},
}))

vi.mock('./loadNativeNode.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./loadNativeNode.js')>()
	return {
		...actual,
		getNodeModule: () => control.nodeModule,
		isServerRuntime: () => control.server,
		importNativeNode: async () => {
			if (control.importFails) throw new Error('native module load failed')
			return control.NativeNode
		},
	}
})

const { resolveEngineOptions } = await import('./resolveEngineOptions.js')
const { selectEngineBackend } = await import('./selectEngineBackend.js')

/** A NativeNode double recording its configs. */
const fakeNativeNode = () => {
	const configs: unknown[] = []
	class NativeNode {
		constructor(config: unknown) {
			configs.push(config)
		}
		rpc = () => null
		close = () => {}
	}
	return { configs, NativeNode }
}

const select = (options: Parameters<typeof resolveEngineOptions>[0]) =>
	selectEngineBackend(options, resolveEngineOptions(options))

beforeEach(() => {
	control.server = true
	control.importFails = false
	control.nodeModule = undefined
	control.NativeNode = undefined
	control.wasmCalls.length = 0
})

describe('selectEngineBackend in a server runtime without getBuiltinModule', () => {
	it('creates the native backend during ready() from the ESM addon', async () => {
		const fake = fakeNativeNode()
		control.NativeNode = fake.NativeNode
		const selection = select({ chainId: 3, hardfork: 'amsterdam' })
		expect(selection.backend).toBeUndefined()
		expect(fake.configs).toEqual([])
		await selection.initBackend!()
		expect(fake.configs).toEqual([
			{ chain_id: 3, hardfork: 'amsterdam', enable_eip8141: false, enable_pq_precompiles: false },
		])
		expect(control.wasmCalls).toEqual([])
	})

	it.each(['ERR_REQUIRE_ESM', 'ERR_REQUIRE_ASYNC_MODULE'])('imports ESM when require throws %s', async (code) => {
		const fake = fakeNativeNode()
		control.NativeNode = fake.NativeNode
		control.nodeModule = {
			createRequire: () => () => {
				throw Object.assign(new Error('ESM only'), { code })
			},
		}
		const selection = select({ chainId: 3, wasm: false })
		expect(selection.backend).toBeUndefined()
		await selection.initBackend!()
		expect(fake.configs).toEqual([{ chain_id: 3 }])
		expect(control.wasmCalls).toEqual([])
	})

	it('reports the missing native addon instead of falling back when wasm is false', async () => {
		control.importFails = true
		await expect(select({ wasm: false }).initBackend!()).rejects.toThrow('native module load failed')
		expect(control.wasmCalls).toEqual([])
	})
})

describe('selectEngineBackend outside server runtimes', () => {
	it('uses WASM by default and throws synchronously when wasm is false', async () => {
		control.server = false
		const fetch = (() => {}) as unknown as typeof globalThis.fetch
		await select({ fetch }).initBackend!()
		expect(control.wasmCalls).toEqual([{ fetch }])
		expect(() => select({ wasm: false })).toThrow(/cannot load the native ZEVM addon/)
	})

	it('rejects disk storage options instead of falling back to in-memory WASM', () => {
		control.server = false
		for (const options of [
			{ datadir: '/tmp/tevm-data' },
			{ storageEngine: 'flat_lsm' as const },
			{ cacheMb: 64 },
			{ historyRetention: 0 },
			{ allowEngineMethods: false },
			{ era1Dir: '/tmp/era1' },
			{ genesisAllocPath: '/tmp/alloc.json' },
		]) {
			expect(() => select(options)).toThrow(
				new TypeError('full-client disk storage options require the native backend, which this runtime cannot load'),
			)
		}
		expect(control.wasmCalls).toEqual([])
	})

	it('forwards wasm bytes, fetch and explicit post-quantum options for wasm: true', async () => {
		const bytes = new Uint8Array([1])
		await select({ wasm: bytes, postQuantum: { enablePqPrecompiles: true } }).initBackend!()
		await select({ wasm: true }).initBackend!()
		expect(control.wasmCalls).toEqual([
			{
				wasm: bytes,
				postQuantum: { enableEip8141: false, enablePqPrecompiles: true },
			},
			{},
		])
	})
})

describe('native dispatch', () => {
	it.each([true, false])('honors sync dispatch through both addon loaders (require=%s)', async (useRequire) => {
		const sync = vi.fn(() => null)
		const asyncRpc = vi.fn(async () => null)
		class NativeNode {
			rpc = sync
			rpcAsync = asyncRpc
			close() {}
		}
		control.NativeNode = NativeNode
		if (useRequire) control.nodeModule = { createRequire: () => () => ({ NativeNode }) }
		const selected = select({ nativeDispatch: 'sync' })
		const backend = selected.backend ?? (await selected.initBackend!())
		await backend.rpc('{"jsonrpc":"2.0","method":"eth_chainId"}')
		expect(sync).toHaveBeenCalledOnce()
		expect(asyncRpc).not.toHaveBeenCalled()
		await backend.close()
	})

	it('rejects invalid dispatch modes and implicit fallback to WASM', () => {
		expect(() => select({ nativeDispatch: 'typo' as 'sync' })).toThrow(/nativeDispatch/)
		control.server = false
		expect(() => select({ nativeDispatch: 'sync' })).toThrow(/native/)
		expect(control.wasmCalls).toEqual([])
	})

	it.each([
		{ backend: { rpc: () => null, close() {} } },
		{ wasm: true },
		{ wasm: new Uint8Array([0]) },
		{ fork: { url: 'http://localhost' } },
		{ datadir: 'data' },
		{ storageEngine: 'legacy_disk' as const },
		{ cacheMb: 32 },
		{ historyRetention: 0 },
		{ era1Dir: 'archives' },
		{ genesisAllocPath: 'genesis.json' },
		{ allowEngineMethods: false },
	])('prevents blocking dispatch with %j', (options) => {
		expect(() => select({ ...options, nativeDispatch: 'sync' })).toThrow(
			new TypeError("nativeDispatch: 'sync' requires a local in-memory native engine"),
		)
	})
})
