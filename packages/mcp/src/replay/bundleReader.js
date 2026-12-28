/**
 * Serves state from a replay bundle. A read outside the bundle fails and is listed in `missing`, because treating
 * unknown state as zero could change the result silently.
 *
 * The engine looks up a few system accounts while it opens a block. Those lookups happen before `strict()` is
 * called and read as empty when the bundle does not hold them.
 *
 * @param {import('./types.js').ReplayBundle['state']} state - Bundled accounts.
 * @returns {import('./types.js').StateReader & {missing: string[], strict: () => void}} Offline reader.
 *
 * @example
 * ```js
 * import { bundleReader } from './bundleReader.js'
 *
 * const reader = bundleReader({})
 * await reader.account('0x0000000000000000000000000000000000000001')
 * ```
 */
export const bundleReader = (state) => {
	const accounts = new Map(Object.entries(state).map(([address, account]) => [address.toLowerCase(), account]))
	/** @type {string[]} */
	const missing = []
	let strict = false
	/** @param {string} what */
	const refuse = (what) => {
		missing.push(what)
		throw new Error(`${what} is not in this replay`)
	}
	return {
		missing,
		known: () =>
			[...accounts].map(([address, { storage }]) => [/** @type {import('viem').Address} */ (address), storage]),
		strict: () => {
			strict = true
		},
		account: async (address) => {
			const account = accounts.get(address.toLowerCase())
			if (account) return { balance: account.balance, nonce: account.nonce, code: account.code }
			return strict ? refuse(`account ${address}`) : { balance: '0x0', nonce: '0x0', code: '0x' }
		},
		storage: async (address, slot) => {
			const value = accounts.get(address.toLowerCase())?.storage[slot]
			if (value !== undefined) return value
			return strict ? refuse(`storage ${address} slot ${slot}`) : `0x${'0'.repeat(64)}`
		},
	}
}
