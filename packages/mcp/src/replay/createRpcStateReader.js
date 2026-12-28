import { padHex } from 'viem'

/**
 * Reads accounts and storage at one block through standard `eth_` methods. Plain reads work on endpoints that refuse
 * `eth_getProof` for older blocks.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {string} block - Block number (hex) or tag whose post-state is read.
 * @returns {import('./types.js').StateReader} Uncached reader.
 *
 * @example
 * ```js
 * import { createRpcRequester } from './createRpcRequester.js'
 * import { createRpcStateReader } from './createRpcStateReader.js'
 *
 * const reader = createRpcStateReader(createRpcRequester('http://127.0.0.1:8545'), 'latest')
 * await reader.account('0x0000000000000000000000000000000000000001')
 * ```
 */
export const createRpcStateReader = (request, block) => ({
	account: async (address) => {
		const [balance, nonce, code] = await Promise.all([
			request('eth_getBalance', [address, block]),
			request('eth_getTransactionCount', [address, block]),
			request('eth_getCode', [address, block]),
		])
		return { balance, nonce, code: code ?? '0x' }
	},
	storage: async (address, slot) => padHex(await request('eth_getStorageAt', [address, slot, block]), { size: 32 }),
})
