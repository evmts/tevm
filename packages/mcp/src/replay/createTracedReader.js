import { padHex, toHex } from 'viem'
import { SYSTEM_CONTRACTS } from './prefetchState.js'

/**
 * Reads the exact state before a mined transaction from the endpoint's own trace. The trace includes the effect of every earlier
 * transaction in the block, so none of them has to be replayed. Many endpoints do not offer it.
 *
 * The engine also reads the block's fee recipient and a few system contracts when it opens a block. When the trace does not
 * list one, the transaction does not use it, so it reads as empty instead of costing a request.
 *
 * The endpoint is not trusted: the run that uses this state is still compared with the receipt.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {import('viem').Hex} hash - Transaction hash.
 * @param {import('./types.js').StateReader} parent - State before the block, for values the trace does not list.
 * @param {import('viem').Address} coinbase - Fee recipient of the block.
 * @returns {Promise<import('./types.js').StateReader | undefined>} `undefined` when the endpoint has no usable trace.
 *
 * @example
 * ```js
 * import { createTracedReader } from './createTracedReader.js'
 *
 * const reader = await createTracedReader(request, hash, parentReader, block.miner)
 * ```
 */
export const createTracedReader = async (request, hash, parent, coinbase) => {
	/** @type {Record<string, {balance?: import('viem').Hex, nonce?: number | string, code?: import('viem').Hex, storage?: Record<import('viem').Hex, import('viem').Hex>}>} */
	const trace = await request('debug_traceTransaction', [hash, { tracer: 'prestateTracer' }]).catch(() => undefined)
	if (!trace || typeof trace !== 'object') return undefined
	const accounts = new Map(
		Object.entries(trace)
			.filter(([address, account]) => /^0x[0-9a-fA-F]{40}$/.test(address) && account && typeof account === 'object')
			.map(([address, account]) => [address.toLowerCase(), account]),
	)
	if (accounts.size === 0) return undefined
	/** @param {string} address */
	const isUnused = (address) => {
		const key = address.toLowerCase()
		return !accounts.has(key) && (key === coinbase.toLowerCase() || SYSTEM_CONTRACTS.has(key))
	}
	return {
		known: () =>
			[...accounts].map(([address, { storage = {} }]) => [
				/** @type {import('viem').Address} */ (address),
				Object.fromEntries(Object.entries(storage).map(([slot, value]) => [slot, padHex(value, { size: 32 })])),
			]),
		account: async (address) => {
			const known = accounts.get(address.toLowerCase())
			if (!known) return isUnused(address) ? { balance: '0x0', nonce: '0x0', code: '0x' } : parent.account(address)
			return { balance: known.balance ?? '0x0', nonce: toHex(BigInt(known.nonce ?? 0)), code: known.code ?? '0x' }
		},
		storage: async (address, slot) => {
			const value = accounts.get(address.toLowerCase())?.storage?.[slot]
			if (value !== undefined) return padHex(value, { size: 32 })
			return isUnused(address) ? toHex(0n, { size: 32 }) : parent.storage(address, slot)
		},
	}
}
