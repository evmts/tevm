import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNativeBackend, restoreInvalidRequests } from './createNativeBackend.js'
import { createZevmEngine } from './createZevmEngine.js'
import type { NativeNode, NativeNodeConfig, NativeNodeConstructor } from './NativeNode.js'

const require = createRequire(import.meta.url)
const RealNativeNode: NativeNodeConstructor = require('@evmts/zevm').NativeNode
const chainIdRequest = '{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'

/** A NativeNode double that answers eth_chainId and records constructor configs, calls and closes. */
const fakeNativeNode = ({ async = false, accepts = (_config: NativeNodeConfig) => true } = {}) => {
	const log = { configs: [] as NativeNodeConfig[], sync: 0, async: 0, closes: 0 }
	const answer = (json: string) => JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(json).id, result: '0x7a69' })
	class Fake implements NativeNode {
		rpcAsync?: (json: string) => Promise<string | null>
		constructor(config: NativeNodeConfig) {
			log.configs.push(config)
			if (!accepts(config)) throw new Error('invalid node configuration or native initialization failed')
			if (async)
				this.rpcAsync = async (json) => {
					log.async++
					return answer(json)
				}
		}
		rpc(json: string) {
			log.sync++
			return answer(json)
		}
		close() {
			log.closes++
		}
	}
	return { NativeNode: Fake, log }
}

afterEach(() => {
	vi.restoreAllMocks()
})

describe('createNativeBackend', () => {
	it('keeps the native wire guards when the caller requests inline dispatch', async () => {
		const { NativeNode, log } = fakeNativeNode({ async: true })
		const backend = createNativeBackend(NativeNode, { chain_id: 31337 }, 'sync')
		expect(await backend.rpc(chainIdRequest)).toBe('{"jsonrpc":"2.0","id":1,"result":"0x7a69"}')
		expect(await backend.rpc(`${chainIdRequest}\0`)).toBe(
			'{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}',
		)
		await backend.close()
		expect(log).toEqual({ configs: [{ chain_id: 31337 }], sync: 1, async: 0, closes: 1 })
	})

	it('dispatches through synchronous rpc when the addon has no rpcAsync', async () => {
		const { NativeNode, log } = fakeNativeNode()
		const backend = createNativeBackend(NativeNode, { chain_id: 1 })
		expect(JSON.parse((await backend.rpc(chainIdRequest))!).result).toBe('0x7a69')
		expect(log).toMatchObject({ configs: [{ chain_id: 1 }], sync: 1, async: 0 })
		backend.close()
		expect(log.closes).toBe(1)
	})

	it('prefers non-blocking rpcAsync when the addon provides it', async () => {
		const { NativeNode, log } = fakeNativeNode({ async: true })
		const backend = createNativeBackend(NativeNode, {})
		const pending = backend.rpc(chainIdRequest)
		expect(pending).toBeInstanceOf(Promise)
		expect(JSON.parse((await pending)!).result).toBe('0x7a69')
		expect(log).toMatchObject({ sync: 0, async: 1 })
	})

	it('preserves native wire values and only repairs missing invalid responses once', async () => {
		const backend = createNativeBackend(RealNativeNode, {})
		try {
			const batch = '[{},{"jsonrpc":"2.0","id":9007199254740993,"method":"eth_chainId"}]'
			const response = await backend.rpc(batch)
			expect(response).toContain('"id":9007199254740993,')
			expect(JSON.parse(response!)).toHaveLength(2)
			// A corrected addon already supplies the error. Adapting its result must be a no-op.
			expect(restoreInvalidRequests(batch, response)).toBe(response)
		} finally {
			backend.close()
		}
	})

	it('guards NUL bytes on both dispatch paths', async () => {
		for (const async of [false, true]) {
			const { NativeNode, log } = fakeNativeNode({ async })
			const response = await createNativeBackend(NativeNode, {}).rpc('{"id":1,"method":"eth_chainId\0"}')
			expect(JSON.parse(response!).error).toEqual({ code: -32700, message: 'Parse error' })
			expect(log.sync + log.async).toBe(0)
		}
	})

	it('asks the caller to upgrade when only the hardfork and post-quantum fields are rejected', () => {
		const { NativeNode, log } = fakeNativeNode({ accepts: (config) => !('hardfork' in config) })
		const config = { chain_id: 5, hardfork: 'bogota', enable_eip8141: true, enable_pq_precompiles: false }
		let thrown: unknown
		try {
			createNativeBackend(NativeNode, config)
		} catch (error) {
			thrown = error
		}
		expect((thrown as Error).message).toMatch(
			/rejected the requested `hardfork` or `postQuantum`.*upgrade `@evmts\/zevm`/,
		)
		expect((thrown as Error).cause).toBeInstanceOf(Error)
		// The probe used the same chain ID and released its handle.
		expect(log.configs).toEqual([config, { chain_id: 5 }])
		expect(log.closes).toBe(1)
		// A probe without chain_id sends an empty config.
		const probe = fakeNativeNode({ accepts: (c) => !('enable_pq_precompiles' in c) })
		expect(() => createNativeBackend(probe.NativeNode, { enable_pq_precompiles: true })).toThrow(/upgrade/)
		expect(probe.log.configs[1]).toEqual({})
	})

	it.each([{ history_retention: 0 }, { allow_engine_methods: false }])(
		'diagnoses rejected full-client settings even for %j',
		(config) => {
			const { NativeNode, log } = fakeNativeNode({ accepts: (options) => Object.keys(options).length === 0 })
			expect(() => createNativeBackend(NativeNode, config)).toThrow(
				'rejected the requested full-client storage or Engine API configuration',
			)
			expect(log.configs).toEqual([config, {}])
			expect(log.closes).toBe(1)
		},
	)

	it('names the first release with full-client storage when an older addon rejects datadir', () => {
		// npm @evmts/zevm@0.2.0 rejects these fields with the same generic error.
		const { NativeNode } = fakeNativeNode({ accepts: (config) => config.datadir === undefined })
		expect(() => createNativeBackend(NativeNode, { datadir: '/tmp/data', storage_engine: 'flat_lsm' })).toThrow(
			'Upgrade `@evmts/zevm` to >= 0.3.0',
		)
	})

	it('preserves invalid value errors without probing for an addon upgrade', () => {
		const { NativeNode, log } = fakeNativeNode({ accepts: (config) => config.hardfork === 'osaka' })
		const config = { chain_id: 5, hardfork: 'typo' }
		expect(() => createNativeBackend(NativeNode, config)).toThrow(
			/^invalid node configuration or native initialization failed$/,
		)
		expect(log.configs).toEqual([config])
	})

	it('keeps the original error when the addon also rejects the plain chain ID, or no extended field was sent', () => {
		const rejectAll = fakeNativeNode({ accepts: () => false })
		expect(() => createNativeBackend(rejectAll.NativeNode, { chain_id: 1, hardfork: 'osaka' })).toThrow(
			'invalid node configuration or native initialization failed',
		)
		expect(rejectAll.log.closes).toBe(0)
		const plain = fakeNativeNode({ accepts: () => false })
		expect(() => createNativeBackend(plain.NativeNode, { chain_id: 1 })).toThrow('invalid node configuration')
		expect(plain.log.configs).toHaveLength(1)
	})

	it('falls back to synchronous rpc when rpcAsync rejects as unsupported by the native binary', async () => {
		const { NativeNode, log } = fakeNativeNode()
		class FallbackNativeNode extends NativeNode {
			constructor(config: NativeNodeConfig) {
				super(config)
				this.rpcAsync = async () => {
					log.async++
					throw new Error('ZEVM addon does not support rpcAsync; rebuild the native addon')
				}
			}
		}
		const backend = createNativeBackend(FallbackNativeNode, { chain_id: 1 })
		expect(JSON.parse((await backend.rpc(chainIdRequest))!).result).toBe('0x7a69')
		expect(JSON.parse((await backend.rpc(chainIdRequest))!).result).toBe('0x7a69')
		expect(log).toMatchObject({ async: 1, sync: 2 })
		backend.close()
	})

	it.each([{}, { hardfork: 'osaka' }, { enable_pq_precompiles: true }])(
		'preserves the original full-client file error with options %j',
		(options) => {
			const failure = new Error('failed to open genesis file: ENOENT')
			const { NativeNode, log } = fakeNativeNode({
				accepts: (config) => {
					if ('genesis_alloc_path' in config) throw failure
					return true
				},
			})
			const config = { ...options, genesis_alloc_path: '/nonexistent/genesis.json' }
			expect(() => createNativeBackend(NativeNode, config)).toThrow(failure)
			expect(log.configs).toEqual([config])
		},
	)

	it('drives the real @evmts/zevm addon', async () => {
		const backend = createNativeBackend(RealNativeNode, { chain_id: 10 })
		expect(JSON.parse((await backend.rpc(chainIdRequest))!).result).toBe('0xa')
		backend.close()
	})
})

describe('createZevmEngine native configuration', () => {
	/** Route the engine's synchronous native loader to `NativeNode`. */
	const useNativeNode = (NativeNode: NativeNodeConstructor) =>
		vi.spyOn(process, 'getBuiltinModule').mockReturnValue({ createRequire: () => () => ({ NativeNode }) } as never)

	it('sends hardfork and post-quantum fields only when the caller set them', async () => {
		const { NativeNode, log } = fakeNativeNode()
		useNativeNode(NativeNode)
		await createZevmEngine().close()
		await createZevmEngine({ chainId: 1 }).close()
		await createZevmEngine({ hardfork: ' Bogota ' }).close()
		await createZevmEngine({ chainId: 1, postQuantum: { enablePqPrecompiles: true } }).close()
		expect(log.configs).toEqual([
			{},
			{ chain_id: 1 },
			{ hardfork: 'bogota', enable_eip8141: true, enable_pq_precompiles: false },
			{ chain_id: 1, enable_eip8141: false, enable_pq_precompiles: true },
		])
	})

	it('serves engine requests through rpcAsync when present', async () => {
		const { NativeNode, log } = fakeNativeNode({ async: true })
		useNativeNode(NativeNode)
		const engine = createZevmEngine()
		expect(await engine.request({ method: 'eth_chainId' })).toBe('0x7a69')
		expect(log).toMatchObject({ sync: 0, async: 1 })
		await engine.close()
	})

	it('matches the installed addon: explicit hardforks either run or fail with the upgrade error', async () => {
		const extended = { chain_id: 1, hardfork: 'bogota', enable_eip8141: true, enable_pq_precompiles: false }
		let addonAccepts = true
		try {
			new RealNativeNode(extended).close()
		} catch {
			addonAccepts = false
		}
		if (!addonAccepts) {
			expect(() => createZevmEngine({ chainId: 1, hardfork: 'bogota' })).toThrow(/upgrade `@evmts\/zevm`/)
			return
		}
		const engine = createZevmEngine({ chainId: 1, hardfork: 'bogota' })
		expect(await engine.request({ method: 'eth_chainId' })).toBe('0x1')
		await engine.close()
	})
})
