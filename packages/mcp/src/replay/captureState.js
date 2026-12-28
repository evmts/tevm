/**
 * Records every account and storage slot that a run reads, so the run can be repeated without the original source.
 *
 * @param {import('./types.js').StateReader} source - State before the transaction.
 * @returns {{reader: import('./types.js').StateReader, state: () => import('./types.js').ReplayBundle['state']}} Recording
 *   reader, and a copy of what it recorded so far.
 *
 * @example
 * ```js
 * import { captureState } from './captureState.js'
 *
 * const { reader, state } = captureState(replayCase.reader)
 * ```
 */
export const captureState = (source) => {
	/** @type {Map<import('viem').Address, import('./types.js').ReplayAccount>} */
	const accounts = new Map()
	/** @type {Map<import('viem').Address, Promise<import('./types.js').ReplayAccount>>} */
	const loading = new Map()
	/** Runs that share this reader get the same object, so none of them loses a slot. @param {import('viem').Address} address */
	const account = (address) => {
		const known = loading.get(address)
		if (known) return known
		const loaded = source.account(address).then((values) => {
			/** @type {import('./types.js').ReplayAccount} */
			const entry = { ...values, storage: {} }
			accounts.set(address, entry)
			return entry
		})
		loading.set(address, loaded)
		loaded.catch(() => loading.delete(address))
		return loaded
	}
	return {
		reader: {
			account,
			storage: async (address, slot) => {
				const { storage } = await account(address)
				storage[slot] ??= await source.storage(address, slot)
				return storage[slot]
			},
			known: () => [...accounts].map(([address, { storage }]) => [address, storage]),
		},
		state: () => structuredClone(Object.fromEntries([...accounts].sort(([a], [b]) => (a < b ? -1 : 1)))),
	}
}
