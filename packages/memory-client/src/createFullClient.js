import { createMemoryClient } from './createMemoryClient.js'

/**
 * Create a viem client backed by a persistent ZEVM `flat_lsm` full client node
 * (FlatDB + PathTrie + NativeFlatKv LSM storage) with Engine API enabled by default.
 * @param {import('./FullClientOptions.js').FullClientOptions} options
 * @returns {import('./MemoryClient.js').MemoryClient}
 * @example
 * import { createFullClient } from '@tevm/memory-client'
 * const client = createFullClient({ datadir: './.zevm-data', cacheMb: 512 })
 * console.log(await client.getBlockNumber())
 * await client.tevmClose()
 */
export function createFullClient(options) {
	if (
		options === null ||
		typeof options !== 'object' ||
		Array.isArray(options) ||
		typeof options.datadir !== 'string' ||
		options.datadir.trim() === '' ||
		options.datadir.includes('\0')
	) {
		throw new TypeError('createFullClient requires a non-empty datadir path without NUL bytes')
	}
	return createMemoryClient({
		...options,
		storageEngine: options.storageEngine ?? 'flat_lsm',
		allowEngineMethods: options.allowEngineMethods ?? true,
		name: options.name ?? 'TEVM Full Client',
		key: options.key ?? 'tevm-full',
	})
}
