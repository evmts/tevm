import { rpc } from './rpc.js'

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * Reads balance, nonce, code, and selected storage of accounts at the latest block, in prestateTracer shape.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {Map<string, Set<string>>} touched - Lowercase addresses mapped to storage keys.
 * @returns {Promise<Record<string, {balance: string, nonce: number | bigint, code?: string, storage?: Record<string, string>}>>} Account state by address.
 *
 * @example
 * ```js
 * import { readAccountState } from './readAccountState.js'
 *
 * const state = await readAccountState(client, new Map([[address, new Set(['0x00'])]]))
 * ```
 */
export const readAccountState = async (client, touched) => {
	const entries = await Promise.all(
		Array.from(touched, async ([address, keys]) => {
			const keyList = Array.from(keys)
			const [balance, nonceHex, code, ...slotValues] = /** @type {[string, string, string, ...string[]]} */ (
				await Promise.all([
					rpc(client, 'eth_getBalance', [address, 'latest']),
					rpc(client, 'eth_getTransactionCount', [address, 'latest']),
					rpc(client, 'eth_getCode', [address, 'latest']),
					...keyList.map((key) => rpc(client, 'eth_getStorageAt', [address, key, 'latest'])),
				])
			)
			const nonceBig = BigInt(nonceHex)
			const nonce = nonceBig <= MAX_SAFE_BIGINT ? Number(nonceBig) : nonceBig
			/** @type {Record<string, string>} */
			const storage = {}
			for (let i = 0; i < keyList.length; i++) {
				storage[/** @type {string} */ (keyList[i])] = /** @type {string} */ (slotValues[i])
			}
			return /** @type {const} */ ([
				address,
				{
					balance,
					nonce,
					...(code !== '0x' ? { code } : {}),
					...(keyList.length > 0 ? { storage } : {}),
				},
			])
		}),
	)
	return Object.fromEntries(entries)
}
