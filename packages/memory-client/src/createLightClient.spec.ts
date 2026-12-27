import type { ZevmLightBackend, ZevmLightStatus } from '@tevm/node'
import { defineChain } from 'viem'
import { mainnet, sepolia } from 'viem/chains'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLightClient } from './createLightClient.js'
import type { LightClient } from './LightClient.js'

const clients: LightClient[] = []
afterEach(async () => {
	await Promise.all(clients.splice(0).map((client) => client.tevmClose()))
})
const track = (client: LightClient) => {
	clients.push(client)
	return client
}

const status = (finalizedSlot: `0x${string}`): ZevmLightStatus => ({
	status: 'synced',
	ready: true,
	network: 'sepolia',
	checkpointSource: 'explicit',
	lastCheckpoint: `0x${'11'.repeat(32)}`,
	optimisticSlot: finalizedSlot,
	safeSlot: finalizedSlot,
	finalizedSlot,
})

/**
 * A light backend double: answers chain ID, block number and balance like a verified upstream,
 * counts syncs, and can hold its sync open until it is closed.
 */
const fakeLight = ({ chainId = '0xaa36a7', holdSync = false } = {}) => {
	const log = { syncs: 0, methods: [] as string[] }
	let releaseSync: ((error: Error) => void) | undefined
	const close = vi.fn(() => releaseSync?.(new Error('ZEVM light client is closed')))
	const backend: ZevmLightBackend = {
		rpc: async (json) => {
			const { id, method } = JSON.parse(json)
			log.methods.push(method)
			const result = { eth_chainId: chainId, eth_blockNumber: '0x10', eth_getBalance: '0x2a' }[method as string]
			return JSON.stringify(
				result === undefined
					? { jsonrpc: '2.0', id, error: { code: -32601, message: `${method} not supported` } }
					: { jsonrpc: '2.0', id, result },
			)
		},
		sync: () => {
			log.syncs++
			if (!holdSync) return Promise.resolve(status(`0x${log.syncs.toString(16)}`))
			return new Promise((_, reject) => {
				releaseSync = reject
			})
		},
		status: () => status(`0x${log.syncs.toString(16)}`),
		close,
	}
	return { backend, close, log }
}

describe('createLightClient', () => {
	it('serves viem public actions from the light backend and reports its network chain', async () => {
		const { backend, log } = fakeLight()
		const client = track(createLightClient({ backend, network: 'sepolia' }))
		expect(client.chain).toBe(sepolia)
		expect(client.name).toBe('TEVM light client')
		expect(client.key).toBe('tevm-light')
		await client.tevmReady()
		expect(await client.getChainId()).toBe(11155111)
		expect(await client.getBlockNumber()).toBe(16n)
		expect(await client.getBalance({ address: '0x0000000000000000000000000000000000000123' })).toBe(42n)
		await expect(client.getGasPrice()).rejects.toThrow(/eth_gasPrice not supported/)
		expect(log.syncs).toBe(0)
		expect(log.methods).toEqual(['eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_gasPrice'])
	})

	it('syncs an injected backend first with autoSync, and exposes sync and status', async () => {
		const { backend, log } = fakeLight({ chainId: '0x1' })
		const custom = defineChain({ ...mainnet, name: 'Custom' })
		const client = track(
			createLightClient({ backend: Promise.resolve(backend), autoSync: true, chain: custom, name: 'n', key: 'k' }),
		)
		expect(client.chain).toBe(custom)
		expect([client.name, client.key]).toEqual(['n', 'k'])
		await client.tevmReady()
		expect(log.syncs).toBe(1)
		expect((await client.tevmLightStatus()).finalizedSlot).toBe('0x1')
		expect((await client.tevmLightSync()).finalizedSlot).toBe('0x2')
		expect(await client.getBlockNumber()).toBe(16n)
	})

	it('defaults to mainnet and closes the backend once on tevmClose', async () => {
		const { backend, close } = fakeLight({ chainId: '0x1' })
		const client = createLightClient({ backend })
		expect(client.chain).toBe(mainnet)
		await Promise.all([client.tevmClose(), client.tevmClose()])
		expect(close).toHaveBeenCalledTimes(1)
		await expect(client.getBlockNumber()).rejects.toThrow('engine is closed')
	})

	it('completes a queued transport RPC before closing the backend', async () => {
		const { backend, close } = fakeLight()
		const rpc = backend.rpc
		const started = Promise.withResolvers<void>()
		const finished = Promise.withResolvers<void>()
		backend.rpc = async (json) => {
			started.resolve()
			await finished.promise
			expect(close).toHaveBeenCalledTimes(0)
			return rpc(json)
		}
		const client = createLightClient({ backend, autoSync: true })
		await client.tevmReady()
		const request = client.transport.tevm.request({ method: 'eth_blockNumber' })
		const closing = client.tevmClose()
		await started.promise
		finished.resolve()
		await expect(request).resolves.toBe('0x10')
		await closing
		expect(close).toHaveBeenCalledTimes(1)
	})

	it('aborts a pending first sync on tevmClose, even with a request waiting behind it', async () => {
		const { backend, close, log } = fakeLight({ holdSync: true })
		const started = Promise.withResolvers<void>()
		const sync = backend.sync
		backend.sync = () => {
			const pending = sync()
			started.resolve()
			return pending
		}
		const client = createLightClient({ backend, autoSync: true })
		const waiting = client.transport.tevm.request({ method: 'eth_blockNumber' })
		const rejected = expect(waiting).rejects.toThrow('ZEVM light client is closed')
		await started.promise
		await Promise.all([client.tevmClose(), rejected])
		expect(close).toHaveBeenCalledTimes(1)
		expect(log.methods).toEqual([])
	})

	it.each([undefined, new Error('release failed')])(
		'releases the backend once after initial sync fails, with cleanup error %s',
		async (closeError) => {
			const { backend, close } = fakeLight()
			const syncError = new Error('invalid checkpoint')
			backend.sync = () => Promise.reject(syncError)
			if (closeError)
				close.mockImplementation(() => {
					throw closeError
				})
			const client = createLightClient({ backend, autoSync: true })
			await expect(client.tevmReady()).rejects.toBe(syncError)
			expect(close).toHaveBeenCalledTimes(1)
			await expect(client.transport.tevm.request({ method: 'eth_blockNumber' })).rejects.toBe(syncError)
			await expect(client.tevmReady()).rejects.toBe(syncError)
			await expect(client.tevmReady()).rejects.toBe(syncError)
			await expect(client.tevmLightSync()).rejects.toBe(syncError)
			await expect(client.tevmLightStatus()).rejects.toBe(syncError)
			if (closeError) await expect(client.tevmClose()).rejects.toBe(closeError)
			else await client.tevmClose()
			await expect(client.tevmReady()).rejects.toThrow('engine is closed')
			await expect(client.tevmLightStatus()).rejects.toThrow('engine is closed')
			expect(close).toHaveBeenCalledTimes(1)
		},
	)

	it('rejects a string autoSync option', () => {
		expect(() =>
			createLightClient({
				consensusRpcUrl: 'https://beacon.test',
				executionRpcUrl: 'https://rpc.test',
				autoSync: 'false' as never,
			}),
		).toThrow(new TypeError('autoSync must be a boolean'))
	})

	it('rejects requests and tevmReady when the backend cannot be created', async () => {
		const client = track(createLightClient({ backend: Promise.reject(new Error('wasm missing')) }))
		await expect(client.tevmReady()).rejects.toThrow('wasm missing')
		await expect(client.getBlockNumber()).rejects.toThrow('wasm missing')
		await expect(client.tevmLightStatus()).rejects.toThrow('wasm missing')
	})

	it('rejects non-object options and rejects post-close light operations', async () => {
		expect(() => createLightClient(null as never)).toThrow(TypeError)
		expect(() => createLightClient([] as never)).toThrow(TypeError)
		const deferred = Promise.withResolvers<ZevmLightBackend>()
		const { backend, close, log } = fakeLight()
		const earlyClosed = createLightClient({ backend: deferred.promise, autoSync: true })
		const closing = earlyClosed.tevmClose()
		deferred.resolve(backend)
		await closing
		expect(log.syncs).toBe(0)
		expect(close).toHaveBeenCalledTimes(1)
		await expect(earlyClosed.tevmReady()).rejects.toThrow('engine is closed')
		await expect(earlyClosed.tevmLightSync()).rejects.toThrow('engine is closed')
		await expect(earlyClosed.tevmLightStatus()).rejects.toThrow('engine is closed')
	})

	it('does not resolve prototype keys as a light-client network chain', async () => {
		const { backend } = fakeLight()
		const client = track(createLightClient({ backend, network: 'toString' as never }))
		expect(client.chain).toBeUndefined()
	})
})

describe('createLightClient over the real @evmts/zevm/browser', () => {
	it.each([
		[{ network: 'goerli' }, /Unsupported ZEVM light-client network/],
		[{ checkpoint: '0x12' }, /checkpoint must be a 0x-prefixed 32-byte hash/],
		[{ executionRpcUrl: 'https://user:pass@rpc.test' }, /without credentials or fragments/],
	])('reports invalid light-client options %j through tevmReady and requests', async (override, message) => {
		const client = track(
			createLightClient({
				consensusRpcUrl: 'https://beacon.test',
				executionRpcUrl: 'https://rpc.test',
				...override,
			} as never),
		)
		await expect(client.tevmReady()).rejects.toThrow(message)
		await expect(client.getBlockNumber()).rejects.toThrow(message)
		// The light client was never created, so status and sync report the same failure.
		await expect(client.tevmLightSync()).rejects.toThrow(message)
	})
})
