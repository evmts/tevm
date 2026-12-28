/**
 * Creates a function that asks an endpoint which state a transaction touches.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {string} block - Block whose state is used.
 * @returns {(transaction: import('./types.js').ReplayTransaction) => Promise<Array<{address: import('viem').Address, storageKeys: import('viem').Hex[]}>>}
 *   Rejects when the endpoint does not support `eth_createAccessList`.
 *
 * @example
 * ```js
 * import { createAccessListReader } from './createAccessListReader.js'
 *
 * const accessList = createAccessListReader(request, '0x1')
 * ```
 */
export const createAccessListReader =
	(request, block) =>
	async ({ from, to, data, value, gas }) => {
		// The gas price is left out, so the sender does not need ETH for the fee.
		const { accessList } = await request('eth_createAccessList', [
			{ from, ...(to ? { to } : {}), data, value, gas },
			block,
		])
		return accessList
	}
