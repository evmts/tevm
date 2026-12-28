import { createZevmEngine } from '@tevm/node'
import { createTransport } from 'viem'

/**
 * Create a viem transport over one isolated ZEVM engine (native or pluggable WASM backend).
 * Retries are disabled because replaying a mutation after a transport failure can execute it twice.
 * @param {import('./MemoryClientOptions.js').MemoryClientOptions} [options]
 * @throws {TypeError} When `chainId` conflicts with `common.id` or an existing engine is paired with a new hash pin.
 * @returns {import('viem').Transport<'tevm', { tevm: import('@tevm/node').ZevmEngine }>}
 * @example
 * import { createClient } from 'viem'
 * import { createTevmTransport } from '@tevm/memory-client'
 * const client = createClient({ transport: createTevmTransport() })
 * await client.transport.tevm.ready()
 * await client.transport.tevm.close()
 */
export function createTevmTransport(options = {}) {
	if (options.engine !== undefined && options.fork?.blockHash !== undefined)
		throw new TypeError('Set fork.blockHash when creating the engine, before passing it to the memory client')
	// An existing engine bypasses createZevmEngine's chain metadata validation.
	if (
		options.engine !== undefined &&
		options.chainId !== undefined &&
		options.common?.id !== undefined &&
		options.chainId !== options.common.id
	) {
		throw new TypeError(
			`chainId (${options.chainId}) conflicts with common.id (${options.common.id}); pass one, or make them equal`,
		)
	}
	const chainId = options.chainId ?? options.common?.id
	const engine = options.engine ?? createZevmEngine({ ...options, ...(chainId === undefined ? {} : { chainId }) })
	return () =>
		createTransport(
			{
				key: 'tevm',
				name: 'ZEVM engine',
				type: 'tevm',
				retryCount: 0,
				request: /** @type {import('viem').EIP1193RequestFn} */ (engine.request),
			},
			{ tevm: engine },
		)
}
