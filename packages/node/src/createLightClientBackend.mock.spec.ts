import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ZevmLightStatus } from './ZevmLightStatus.js'

const browser = vi.hoisted(() => ({ module: {} as Record<string, unknown> }))

vi.mock('@evmts/zevm/browser', () => {
	return {
		get createWasmLightClient() {
			return browser.module['createWasmLightClient']
		},
	}
})

const { createLightClientBackend } = await import('./createLightClientBackend.js')
const { createZevmEngine } = await import('./createZevmEngine.js')

beforeEach(() => {
	browser.module = {}
})

const status: ZevmLightStatus = {
	status: 'synced',
	ready: true,
	network: 'sepolia',
	checkpointSource: 'explicit',
	lastCheckpoint: `0x${'11'.repeat(32)}`,
	optimisticSlot: '0x10',
	safeSlot: '0xf',
	finalizedSlot: '0xe',
}

/** A `createWasmLightClient` double recording its options and calls. */
const fakeLightClient = ({ syncFails = false } = {}) => {
	const log = { options: [] as unknown[], syncs: 0, rpcs: [] as string[], closes: 0 }
	const createWasmLightClient = async (options: unknown) => {
		log.options.push(options)
		return {
			sync: async () => {
				log.syncs++
				if (syncFails) throw new Error('consensus upstream unreachable')
				return status
			},
			status: () => status,
			rpc: async (json: string) => {
				log.rpcs.push(json)
				return JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(json).id, result: '0x5' })
			},
			close: () => {
				log.closes++
			},
		}
	}
	return { createWasmLightClient, log }
}

/** Point the mocked `@evmts/zevm/browser` at `module`. */
const withBrowserModule = (module: Record<string, unknown>) => {
	browser.module = module
}

const endpoints = { consensusRpcUrl: 'https://beacon.test', executionRpcUrl: 'https://rpc.test' } as const

describe('createLightClientBackend', () => {
	it('syncs before returning and forwards every option except autoSync', async () => {
		const fake = fakeLightClient()
		withBrowserModule({ createWasmLightClient: fake.createWasmLightClient })
		const fetch = (() => {}) as unknown as typeof globalThis.fetch
		const checkpoint = `0x${'ab'.repeat(32)}` as const
		const backend = await createLightClientBackend({ ...endpoints, network: 'sepolia', checkpoint, fetch })
		expect(fake.log.options).toEqual([{ ...endpoints, network: 'sepolia', checkpoint, fetch }])
		expect(fake.log.syncs).toBe(1)
		expect(backend.status()).toEqual(status)
		expect(await backend.sync()).toEqual(status)
		expect(fake.log.syncs).toBe(2)
		expect(JSON.parse((await backend.rpc('{"jsonrpc":"2.0","id":4,"method":"eth_blockNumber"}'))!)).toEqual({
			jsonrpc: '2.0',
			id: 4,
			result: '0x5',
		})
		expect(JSON.parse((await backend.rpc('{"id":1,"method":"eth_chainId\0"}'))!).error.code).toBe(-32700)
		expect(fake.log.rpcs).toHaveLength(1)
		backend.close()
		expect(fake.log.closes).toBe(1)
	})

	it('skips the first sync with autoSync: false', async () => {
		const fake = fakeLightClient()
		withBrowserModule({ createWasmLightClient: fake.createWasmLightClient })
		await createLightClientBackend({ ...endpoints, autoSync: false })
		expect(fake.log.syncs).toBe(0)
		expect(fake.log.options).toEqual([endpoints])
	})

	it('closes the light client when the first sync fails', async () => {
		const fake = fakeLightClient({ syncFails: true })
		withBrowserModule({ createWasmLightClient: fake.createWasmLightClient })
		await expect(createLightClientBackend(endpoints)).rejects.toThrow('consensus upstream unreachable')
		expect(fake.log.closes).toBe(1)
	})

	it('backs a ZevmEngine', async () => {
		const fake = fakeLightClient()
		withBrowserModule({ createWasmLightClient: fake.createWasmLightClient })
		const engine = createZevmEngine({ backend: await createLightClientBackend(endpoints) })
		expect(await engine.request({ method: 'eth_blockNumber' })).toBe('0x5')
		await engine.close()
		expect(fake.log.closes).toBe(1)
	})

	it('asks to upgrade @evmts/zevm when createWasmLightClient is missing (0.1.0)', async () => {
		withBrowserModule({ createWasmLightClient: undefined })
		await expect(createLightClientBackend(endpoints)).rejects.toThrow(/requires `@evmts\/zevm` >= 0\.2\.0/)
	})

	it('explains a missing @evmts/zevm/browser', async () => {
		vi.resetModules()
		vi.doMock('@evmts/zevm/browser', () => {
			throw new Error('Cannot find package')
		})
		const fresh = await import('./createLightClientBackend.js')
		await expect(fresh.createLightClientBackend(endpoints)).rejects.toThrow(/Install `@evmts\/zevm` \(>= 0\.2\.0\)/)
		vi.doUnmock('@evmts/zevm/browser')
	})

	it('rejects a missing options object and a non-boolean autoSync before loading WASM', async () => {
		await expect(createLightClientBackend(undefined as never)).rejects.toThrow('requires an options object')
		await expect(createLightClientBackend({ ...endpoints, autoSync: 'yes' as never })).rejects.toThrow(
			'autoSync must be a boolean',
		)
	})
})
