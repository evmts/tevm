import { createLightClientBackend, createZevmEngine } from '@tevm/node'
import { createClient, publicActions } from 'viem'
import { holesky, hoodi, mainnet, sepolia } from 'viem/chains'
import { createTevmTransport } from './createTevmTransport.js'

/** Viem chain for each light-client network. */
const CHAINS = { mainnet, sepolia, holesky, hoodi }

/**
 * Create the light backend, then run its first sync separately, so `close` can abort the sync.
 * @param {import('./LightClientOptions.js').LightClientOptions} options
 * @returns {{
 *   created: Promise<import('@tevm/node').ZevmLightBackend>
 *   ready: Promise<import('@tevm/node').ZevmLightBackend>
 *   closeLight: () => Promise<void>
 *   ensureOpen: () => void
 *   isSyncPending: () => boolean
 * }}
 */
const startBackend = (options) => {
	if (options === null || typeof options !== 'object' || Array.isArray(options))
		throw new TypeError('createLightClient requires an options object')
	const { chain: _chain, name: _name, key: _key, backend, autoSync, ...lightOptions } = options
	if (autoSync !== undefined && typeof autoSync !== 'boolean') throw new TypeError('autoSync must be a boolean')
	const created =
		backend === undefined
			? createLightClientBackend({
					.../** @type {import('@tevm/node').ZevmLightClientOptions} */ (lightOptions),
					autoSync: false,
				})
			: Promise.resolve(backend)
	let closed = false
	/** @type {{ error: unknown } | undefined} */
	let syncFailure
	const ensureOpen = () => {
		if (closed) throw new Error('engine is closed')
		if (syncFailure) throw syncFailure.error
	}
	/** @type {Promise<void> | undefined} */
	let closing
	// Releasing a failed backend is distinct from the caller closing the client.
	const release = () =>
		(closing ??= created.then(
			(light) => light.close(),
			() => {},
		))
	const closeLight = () => {
		closed = true
		return release()
	}
	let syncPending = autoSync ?? backend === undefined
	const ready = syncPending
		? created
				.then(async (light) => {
					ensureOpen()
					try {
						await light.sync()
					} catch (error) {
						// A cleanup failure must leave the sync failure observable through readiness and RPC.
						syncFailure = { error }
						await release().catch(() => {})
						throw error
					}
					ensureOpen()
					return light
				})
				.finally(() => {
					syncPending = false
				})
		: created
	// Failures surface through requests and tevmReady, never as an unhandled rejection.
	ready.catch(() => {})
	return { created, ready, closeLight, ensureOpen, isSyncPending: () => syncPending }
}

/**
 * Create a read-only viem `PublicClient` over `@evmts/zevm`'s consensus-verifying WebAssembly
 * light client (`@evmts/zevm` >= 0.2.0). The light client verifies beacon headers from
 * `consensusRpcUrl` and proves every execution answer from `executionRpcUrl` against them.
 * Runs in browsers, workers, Bun, Deno and Node.js.
 *
 * The client is returned at once. Requests and `tevmReady` wait for backend creation and the first
 * sync when `autoSync` is enabled. `autoSync` defaults to true for endpoint-created clients and
 * false for injected backends. Initialization failures reject both requests and `tevmReady`.
 * A failed first sync also rejects subsequent readiness, sync and status checks with the
 * original error until the client is explicitly closed.
 * `tevmLightSync` advances the client and `tevmLightStatus` reports slots.
 * @param {import('./LightClientOptions.js').LightClientOptions} options
 * @returns {import('./LightClient.js').LightClient}
 * @throws {TypeError} When `autoSync` is set to a non-boolean value.
 * @example
 * import { createLightClient } from '@tevm/memory-client'
 * const client = createLightClient({
 *   network: 'mainnet',
 *   consensusRpcUrl: 'https://beacon.example',
 *   executionRpcUrl: 'https://rpc.example',
 * })
 * await client.tevmReady()
 * console.log(await client.getBlockNumber(), (await client.tevmLightStatus()).finalizedSlot)
 * await client.tevmClose()
 */
export function createLightClient(options) {
	const { created, ready, closeLight, ensureOpen, isSyncPending } = startBackend(options)
	const engine = createZevmEngine({ backend: { rpc: async (json) => (await ready).rpc(json), close: closeLight } })
	const network = options.network ?? 'mainnet'
	const chain = options.chain ?? (Object.hasOwn(CHAINS, network) ? CHAINS[network] : undefined)
	return createClient({
		chain,
		name: options.name ?? 'TEVM light client',
		key: options.key ?? 'tevm-light',
		cacheTime: 0,
		transport: createTevmTransport({ engine }),
	})
		.extend(publicActions)
		.extend(() => ({
			tevmReady: async () => {
				ensureOpen()
				await Promise.all([engine.ready(), ready])
				ensureOpen()
			},
			tevmClose: async () => {
				// A request awaiting first sync can hold the engine queue until the backend aborts sync.
				const abortSync = isSyncPending() ? closeLight() : undefined
				await Promise.all([abortSync, engine.close()])
			},
			tevmLightSync: async () => {
				const light = await created
				ensureOpen()
				return light.sync()
			},
			tevmLightStatus: async () => {
				const light = await created
				ensureOpen()
				return light.status()
			},
		}))
}
