import { describe, expect, it, vi } from 'vitest'

const browser = vi.hoisted(() => ({ module: {} as Record<string, unknown> }))

vi.mock('@evmts/zevm/browser', () => {
	return {
		get createWasmBackend() {
			return browser.module['createWasmBackend']
		},
		get createWasmLightClient() {
			return browser.module['createWasmLightClient']
		},
		get wasmBackendCapabilities() {
			return browser.module['wasmBackendCapabilities']
		},
	}
})

const { createWasmBackend } = await import('./createWasmBackend.js')
const { createZevmEngine } = await import('./createZevmEngine.js')

/** Point the mocked `@evmts/zevm/browser` at `module`. */
const withBrowserModule = (module: Record<string, unknown>) => {
	browser.module = module
}

describe('createWasmBackend forwarding', () => {
	it.each([true, false])('verifies a strict fork on a fresh reactor even with constructor support %s', async (fork) => {
		const hash = '0x' + '11'.repeat(32)
		const seen: unknown[] = []
		const create = vi.fn(async () => ({
			rpc: (json: string) => {
				const request = JSON.parse(json)
				seen.push(request)
				const result =
					request.method === 'anvil_reset'
						? true
						: {
								fork: { enabled: true, follow: false, blockHash: hash, blockNumber: '0x2a' },
							}
				return JSON.stringify({ jsonrpc: '2.0', id: request.id, result })
			},
			close: vi.fn(),
		}))
		withBrowserModule({ createWasmBackend: create, wasmBackendCapabilities: { fork } })
		const backend = await createWasmBackend({ fork: { url: 'https://upstream', blockHash: hash } })
		expect(create).toHaveBeenCalledExactlyOnceWith({})
		expect(seen).toEqual([
			{
				jsonrpc: '2.0',
				id: 1,
				method: 'anvil_reset',
				params: [{ forking: { jsonRpcUrl: 'https://upstream', blockHash: hash } }],
			},
			{ jsonrpc: '2.0', id: 2, method: 'zevm_nodeInfo' },
		])
		await backend.close()
	})

	it('releases legacy Wasm reactors that silently ignore a hash', async () => {
		const close = vi.fn()
		const rpc = vi.fn((json: string) => {
			const { id, method } = JSON.parse(json)
			const result = method === 'anvil_reset' ? true : { fork: { enabled: true, blockNumber: '0x2a' } }
			return JSON.stringify({ jsonrpc: '2.0', id, result })
		})
		withBrowserModule({ createWasmLightClient: vi.fn(), createWasmBackend: async () => ({ rpc, close }) })
		const fork = { url: 'https://upstream', blockNumber: 42, blockHash: '0x' + 'ab'.repeat(32) }
		await expect(createWasmBackend({ fork })).rejects.toMatchObject({ code: -32016 })
		expect(rpc).toHaveBeenCalledTimes(2)
		expect(close).toHaveBeenCalledTimes(1)
	})

	it('forwards only the set options, including fork, fetch, hardfork and postQuantum', async () => {
		const received: unknown[] = []
		const inner = { rpc: vi.fn(() => '{"jsonrpc":"2.0","id":1,"result":"0x1"}'), close: vi.fn() }
		withBrowserModule({
			wasmBackendCapabilities: { fork: true, fetch: true, hardfork: true, postQuantum: true },
			createWasmBackend: async (options: unknown) => {
				received.push(options)
				return inner
			},
		})
		const fetch = (() => {}) as unknown as typeof globalThis.fetch
		const fork = { url: 'https://upstream', blockNumber: 1, cacheDir: '/tmp/c' }
		const backend = await createWasmBackend({
			chainId: 2,
			fork,
			fetch,
			hardfork: 'bogota',
			postQuantum: { enableEip8141: true },
		})
		await createWasmBackend()
		expect(received).toEqual([
			{ chainId: 2, fork, fetch, hardfork: 'bogota', postQuantum: { enableEip8141: true } },
			{},
		])
		expect(backend.rpc('{"id":1}')).toBe('{"jsonrpc":"2.0","id":1,"result":"0x1"}')
		expect(JSON.parse(backend.rpc('\0') as string).error.code).toBe(-32700)
		expect(inner.rpc).toHaveBeenCalledTimes(1)
		backend.close()
		expect(inner.close).toHaveBeenCalledTimes(1)
	})

	it.each([
		[{ hardfork: 'bogota' }, 'hardfork'],
		[{ postQuantum: { enableEip8141: false } }, 'postQuantum'],
		[{ fetch: globalThis.fetch }, 'fetch'],
	])('rejects unsupported explicit WASM options %j before creating the reactor', async (options, key) => {
		const create = vi.fn()
		withBrowserModule({ createWasmBackend: create })
		await expect(createWasmBackend(options)).rejects.toThrow(new RegExp(`does not support .${key}.`))
		expect(create).not.toHaveBeenCalled()
	})

	it.each([true, false])(
		'configures an engine fork exactly once with constructor support %s',
		async (forkSupported) => {
			const fork = { url: 'https://upstream', blockNumber: 8, cacheDir: '/tmp/c' }
			const fetch = globalThis.fetch
			const rpc = vi.fn((json: string) => {
				const { id, method } = JSON.parse(json)
				return JSON.stringify({ jsonrpc: '2.0', id, result: method === 'eth_chainId' ? '0x1' : true })
			})
			const create = vi.fn(async (options: Record<string, unknown>) => {
				if (!forkSupported && 'fork' in options) throw new Error('unexpected constructor option fork')
				return { rpc, close: () => {} }
			})
			withBrowserModule({
				createWasmBackend: create,
				wasmBackendCapabilities: { fetch: true, fork: forkSupported },
			})
			const engine = createZevmEngine({ wasm: true, fork, fetch })
			await engine.ready()
			expect(create).toHaveBeenCalledExactlyOnceWith(forkSupported ? { fork, fetch } : { fetch })
			if (forkSupported) expect(rpc).not.toHaveBeenCalled()
			else
				expect(rpc).toHaveBeenCalledExactlyOnceWith(
					JSON.stringify({
						method: 'anvil_reset',
						params: [{ forking: { jsonRpcUrl: fork.url, blockNumber: 8, cacheDir: '/tmp/c' } }],
						jsonrpc: '2.0',
						id: 1,
					}),
				)
			await engine.close()
		},
	)

	it('releases the WASM reactor on fork reset failure and retains the RPC error', async () => {
		const close = vi.fn(() => {
			throw new Error('close failed')
		})
		withBrowserModule({
			createWasmBackend: async () => ({
				rpc: () => '{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}',
				close,
			}),
		})
		await expect(createWasmBackend({ fork: { url: 'https://upstream' } })).rejects.toMatchObject({ code: -32601 })
		expect(close).toHaveBeenCalledTimes(1)
	})

	it('supports @evmts/zevm >= 0.2.0 modules exporting createWasmLightClient without wasmBackendCapabilities', async () => {
		const received: unknown[] = []
		const inner = { rpc: vi.fn(() => '{"jsonrpc":"2.0","id":1,"result":"0x1"}'), close: vi.fn() }
		withBrowserModule({
			createWasmLightClient: async () => ({}),
			createWasmBackend: async (options: unknown) => {
				received.push(options)
				return inner
			},
		})
		const fetch = (() => {}) as unknown as typeof globalThis.fetch
		const fork = { url: 'https://upstream', blockNumber: 12 }
		await createWasmBackend({
			chainId: 1,
			fork,
			fetch,
			hardfork: 'bogota',
			postQuantum: { enableEip8141: true },
		})
		expect(received).toEqual([{ chainId: 1, fork, fetch, hardfork: 'bogota', postQuantum: { enableEip8141: true } }])
	})

	it('rejects null or array options before loading WASM', async () => {
		withBrowserModule({})
		await expect(createWasmBackend(null as never)).rejects.toThrow('createWasmBackend requires an options object')
		await expect(createWasmBackend([] as never)).rejects.toThrow('createWasmBackend requires an options object')
	})

	it('rejects a non-function fetch before loading WASM', async () => {
		withBrowserModule({})
		await expect(createWasmBackend({ fetch: 'nope' as never })).rejects.toThrow('fetch must be a function')
	})

	it('asks to upgrade when @evmts/zevm/browser lacks createWasmBackend', async () => {
		withBrowserModule({ createWasmBackend: undefined })
		await expect(createWasmBackend()).rejects.toThrow(/does not export `createWasmBackend`/)
	})

	it('explains a missing @evmts/zevm/browser', async () => {
		vi.resetModules()
		vi.doMock('@evmts/zevm/browser', () => {
			throw new Error('Cannot find package')
		})
		const fresh = await import('./createWasmBackend.js')
		await expect(fresh.createWasmBackend()).rejects.toThrow(/could not load `@evmts\/zevm\/browser`/)
		vi.doUnmock('@evmts/zevm/browser')
	})
})
