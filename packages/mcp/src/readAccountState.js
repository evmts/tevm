import { rpc } from './rpc.js'

/**
 * Reads balance, nonce, code, and selected storage of accounts at the latest block, in prestateTracer shape.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {Map<string, Set<string>>} touched - Lowercase addresses mapped to storage keys.
 * @returns {Promise<Record<string, {balance: string, nonce: number, code?: string, storage?: Record<string, string>}>>} Account state by address.
 *
 * @example
 * ```js
 * import { readAccountState } from './readAccountState.js'
 *
 * const state = await readAccountState(client, new Map([[address, new Set(['0x00'])]]))
 * ```
 */
export const readAccountState = async (client, touched) => {
	/** @type {Record<string, {balance: string, nonce: number, code?: string, storage?: Record<string, string>}>} */
	const state = {}
	for (const [address, keys] of touched) {
		const [balance, nonce, code] = /** @type {[string, string, string]} */ (
			await Promise.all([
				rpc(client, 'eth_getBalance', [address, 'latest']),
				rpc(client, 'eth_getTransactionCount', [address, 'latest']),
				rpc(client, 'eth_getCode', [address, 'latest']),
			])
		)
		/** @type {Record<string, string>} */
		const storage = {}
		for (const key of keys) {
			storage[key] = /** @type {string} */ (await rpc(client, 'eth_getStorageAt', [address, key, 'latest']))
		}
		state[address] = {
			balance,
			nonce: Number(BigInt(nonce)),
			...(code !== '0x' ? { code } : {}),
			...(keys.size > 0 ? { storage } : {}),
		}
	}
	return state
}
