/**
 * Keeps the most recent replay bundles in memory, so a tool result can refer to one by ID instead of returning
 * hundreds of kilobytes to the model.
 *
 * @param {number} [capacity] - Number of bundles kept. The oldest is dropped first.
 * @returns {{add: (bundle: import('./types.js').ReplayBundle) => string, get: (id: string) => import('./types.js').ReplayBundle}} Store.
 *
 * @example
 * ```js
 * import { createReplayStore } from './createReplayStore.js'
 *
 * const store = createReplayStore()
 * const id = store.add(bundle)
 * store.get(id)
 * ```
 */
export const createReplayStore = (capacity = 8) => {
	/** @type {Map<string, import('./types.js').ReplayBundle>} */
	const bundles = new Map()
	return {
		add: (bundle) => {
			const id = bundle.digest.slice('sha256:'.length, 'sha256:'.length + 16)
			bundles.delete(id)
			bundles.set(id, bundle)
			for (const oldest of bundles.keys()) {
				if (bundles.size <= capacity) break
				bundles.delete(oldest)
			}
			return id
		},
		get: (id) => {
			const bundle = bundles.get(id)
			if (!bundle)
				throw new Error(`Unknown replayId ${id}. The server keeps the last ${capacity}. Call evm_explain_revert again.`)
			return bundle
		},
	}
}
