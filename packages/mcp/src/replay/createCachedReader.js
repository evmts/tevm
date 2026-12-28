import { ReplayStateError } from './ReplayStateError.js'

/**
 * Wraps a state reader with a cache and a failure log, so several engine runs share one set of upstream reads.
 *
 * @param {import('./types.js').StateReader} source - Reader for the state before the block.
 * @returns {import('./types.js').StateReader & {failures: string[], assertComplete: () => void, reads: () => number, forgetFailures: () => void}} Cached reader.
 *
 * @example
 * ```js
 * import { createCachedReader } from './createCachedReader.js'
 *
 * const reader = createCachedReader({
 *   account: async () => ({ balance: '0x0', nonce: '0x0', code: '0x' }),
 *   storage: async () => '0x0',
 * })
 * await reader.account('0x0000000000000000000000000000000000000001')
 * reader.assertComplete()
 * ```
 */
export const createCachedReader = (source) => {
	/** @type {Map<string, Promise<any>>} */
	const cache = new Map()
	/** @type {string[]} */
	const failures = []
	/** @type {Map<import('viem').Address, Record<import('viem').Hex, import('viem').Hex>>} */
	const loaded = new Map(source.known?.().map(([address, storage]) => [address, { ...storage }]))
	/**
	 * @template T
	 * @param {string} key
	 * @param {string} label
	 * @param {() => Promise<T>} load
	 * @returns {Promise<T>}
	 */
	const once = (key, label, load) => {
		const known = cache.get(key)
		if (known) return known
		const pending = load().catch((error) => {
			// Read again next time. The endpoint may only have been busy.
			cache.delete(key)
			failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`)
			throw error
		})
		cache.set(key, pending)
		return pending
	}
	return {
		failures,
		known: () => [...loaded],
		reads: () => cache.size,
		forgetFailures: () => {
			failures.length = 0
		},
		assertComplete: () => {
			if (failures.length > 0) throw new ReplayStateError(failures)
		},
		account: (address) => {
			const key = /** @type {import('viem').Address} */ (address.toLowerCase())
			return once(key, `account ${key}`, () => source.account(key))
		},
		storage: (address, slot) => {
			const key = /** @type {import('viem').Address} */ (address.toLowerCase())
			return once(`${key}:${slot}`, `storage ${key} slot ${slot}`, async () => {
				const value = await source.storage(key, slot)
				const storage = loaded.get(key) ?? {}
				storage[slot] = value
				loaded.set(key, storage)
				return value
			})
		},
	}
}
