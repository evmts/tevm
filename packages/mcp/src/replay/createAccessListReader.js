/**
 * Creates a function that asks an endpoint which state a transaction touches. Each transaction is asked for once.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {string} block - Block whose state is used.
 * @returns {(transaction: import('./types.js').MinedTransaction) => Promise<Array<{address: import('viem').Address, storageKeys: import('viem').Hex[]}>>}
 *   Rejects when the endpoint does not support `eth_createAccessList`.
 *
 * @example
 * ```js
 * import { createAccessListReader } from './createAccessListReader.js'
 *
 * const accessList = createAccessListReader(request, '0x1')
 * ```
 */
export const createAccessListReader = (request, block) => {
	/** @type {WeakMap<import('./types.js').MinedTransaction, Promise<any>>} */
	const answers = new WeakMap()
	return (transaction) => {
		const known = answers.get(transaction)
		if (known) return known
		const { from, to, data, value, gas } = transaction
		// The gas price is left out, so the sender does not need ETH for the fee.
		const call = { from, ...(to ? { to } : {}), data, value, gas }
		const pending = request('eth_createAccessList', [call, block]).then(({ accessList }) => accessList)
		answers.set(transaction, pending)
		// Ask again next time. The endpoint may only have been busy.
		pending.catch(() => answers.delete(transaction))
		return pending
	}
}
