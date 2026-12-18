import { guardNulBytes } from './guardNulBytes.js'

/**
 * Validate the options this module owns. `@evmts/zevm/browser` validates network, endpoints,
 * checkpoint and fetch itself.
 * @param {import('./ZevmLightClientOptions.js').ZevmLightClientOptions} options
 */
const validate = (options) => {
	if (options === null || typeof options !== 'object' || Array.isArray(options))
		throw new TypeError('createLightClientBackend requires an options object')
	if (options.autoSync !== undefined && typeof options.autoSync !== 'boolean')
		throw new TypeError('autoSync must be a boolean')
}

/**
 * Import `@evmts/zevm/browser` and return its `createWasmLightClient`.
 * @returns {Promise<NonNullable<typeof import('@evmts/zevm/browser').createWasmLightClient>>}
 */
const loadLightClientFactory = async () => {
	/** @type {{ createWasmLightClient?: typeof import('@evmts/zevm/browser').createWasmLightClient }} */
	let mod
	try {
		mod = await import('@evmts/zevm/browser')
	} catch (cause) {
		throw new Error(
			'@tevm/node could not load `@evmts/zevm/browser` for the WASM light client. Install `@evmts/zevm` (>= 0.2.0).',
			{ cause },
		)
	}
	if (typeof mod?.createWasmLightClient !== 'function')
		throw new Error(
			'`@evmts/zevm/browser` does not export `createWasmLightClient`. The light client requires `@evmts/zevm` >= 0.2.0; upgrade `@evmts/zevm`.',
		)
	return mod.createWasmLightClient
}

/**
 * Create a {@link import('./ZevmLightBackend.js').ZevmLightBackend} over `@evmts/zevm`'s
 * consensus-verifying WebAssembly light client. The client verifies beacon headers from
 * `consensusRpcUrl` and proves every execution answer from `executionRpcUrl` against them, so neither
 * upstream is trusted. Runs in browsers, workers, Bun, Deno and Node.js with no Node built-ins.
 *
 * With `autoSync` (the default) the backend is returned after the first `sync()`, so it can answer
 * requests at once. With `autoSync: false`, the factory returns as soon as WASM initialization completes.
 * @param {import('./ZevmLightClientOptions.js').ZevmLightClientOptions} options
 * @returns {Promise<import('./ZevmLightBackend.js').ZevmLightBackend>}
 * @throws {TypeError} When options are invalid (also raised by `@evmts/zevm/browser` for bad endpoints,
 * checkpoints, networks or `fetch`).
 * @throws {Error} When `@evmts/zevm` is missing or older than 0.2.0, or WASM loading or the first sync fails.
 * The light client is closed before a failed first sync rejects.
 * @example
 * import { createLightClientBackend, createZevmEngine } from '@tevm/node'
 * const backend = await createLightClientBackend({
 *   network: 'mainnet',
 *   consensusRpcUrl: 'https://beacon.example',
 *   executionRpcUrl: 'https://rpc.example',
 * })
 * const engine = createZevmEngine({ backend })
 * console.log(await engine.request({ method: 'eth_blockNumber' }), backend.status().finalizedSlot)
 * await engine.close()
 */
export async function createLightClientBackend(options) {
	validate(options)
	const { autoSync = true, ...clientOptions } = options
	const createWasmLightClient = await loadLightClientFactory()
	const client = await createWasmLightClient(clientOptions)
	if (autoSync) {
		try {
			await client.sync()
		} catch (error) {
			try {
				await client.close()
			} catch {
				// Preserve the initial sync error over a cleanup failure.
			}
			throw error
		}
	}
	return {
		// Reject raw NUL bytes up front for parity with the native C-string boundary (RFC 8259).
		rpc: guardNulBytes((json) => client.rpc(json)),
		close: () => client.close(),
		sync: () => client.sync(),
		status: () => client.status(),
	}
}
