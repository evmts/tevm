import { createRpcStateReader } from './createRpcStateReader.js'

/**
 * Wraps the open engine as a state reader and records every account and slot that is read through it. Earlier
 * transactions are already applied, so the record is the exact state before the replayed transaction, and it holds
 * nothing that a replay did not ask for.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Engine from `reconcileCase`.
 * @returns {{reader: import('./types.js').StateReader, state: () => Record<import('viem').Address, import('./types.js').ReplayAccount>}} Recording reader.
 *
 * @example
 * ```js
 * import { captureState } from './captureState.js'
 *
 * const { reader, state } = captureState(run.engine)
 * ```
 */
export const captureState = (engine) => {
	const source = createRpcStateReader((method, params) => engine.request(method, params), 'latest')
	/** @type {Map<import('viem').Address, import('./types.js').ReplayAccount>} */
	const accounts = new Map()
	/** @param {import('viem').Address} address */
	const account = async (address) => {
		const known = accounts.get(address)
		if (known) return known
		/** @type {import('./types.js').ReplayAccount} */
		const loaded = { ...(await source.account(address)), storage: {} }
		accounts.set(address, loaded)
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
		},
		state: () => Object.fromEntries([...accounts].sort(([a], [b]) => (a < b ? -1 : 1))),
	}
}
