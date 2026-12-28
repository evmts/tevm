import { toHex } from 'viem'
import { createAccessListReader } from './createAccessListReader.js'
import { createCachedReader } from './createCachedReader.js'
import { createRpcStateReader } from './createRpcStateReader.js'
import { hardforkForBlock } from './hardforkForBlock.js'
import { toBlockEnvironment } from './loadTransactionCase.js'

const DEFAULT_GAS = 16_777_216n

/**
 * Prepares a call that was never mined, as `eth_call` would run it at one block.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller for a chain or a session.
 * @param {{from: import('viem').Address, to?: import('viem').Address, data: import('viem').Hex, value?: bigint, gas?: bigint}} call - Call to run.
 * @param {{blockNumber?: bigint, hardfork?: string}} [options] - Block to run at (default latest) and fork override.
 * @returns {Promise<import('./loadTransactionCase.js').ReplayCase>} Replay case.
 *
 * @example
 * ```js
 * import { createRpcRequester } from './createRpcRequester.js'
 * import { loadCallCase } from './loadCallCase.js'
 *
 * const replayCase = await loadCallCase(createRpcRequester('http://127.0.0.1:8545'), {
 *   from: '0x0000000000000000000000000000000000000001',
 *   to: '0x0000000000000000000000000000000000000002',
 *   data: '0x',
 * })
 * ```
 */
export const loadCallCase = async (request, call, options = {}) => {
	const selector = options.blockNumber === undefined ? 'latest' : toHex(options.blockNumber)
	const [chainIdHex, header] = await Promise.all([
		request('eth_chainId', []),
		request('eth_getBlockByNumber', [selector, false]),
	])
	if (!header) throw new Error(`Block ${selector} was not found.`)
	const chosen = hardforkForBlock(Number(chainIdHex), header)
	const number = BigInt(header.number)
	const parent = number === 0n ? header : await request('eth_getBlockByNumber', [toHex(number - 1n), false])
	if (!parent) throw new Error(`Block ${number - 1n} was not found, and the call needs it.`)
	const block = toBlockEnvironment(header, parent)
	/** @type {string[]} */
	const warnings = []
	if (number === 0n) {
		// The engine forks from a parent block, and the genesis block has none.
		block.number = '0x1'
		block.parentHash = header.hash
		warnings.push('The call ran in block 1, because the session has not mined a block yet.')
	}
	if (BigInt(block.timestamp) === 0n) block.timestamp = '0x1'
	const limit = BigInt(header.gasLimit)
	return {
		chainId: Number(chainIdHex),
		block,
		transaction: {
			from: call.from,
			...(call.to ? { to: call.to } : {}),
			data: call.data,
			value: toHex(call.value ?? 0n),
			gas: toHex(call.gas ?? (limit < DEFAULT_GAS ? limit : DEFAULT_GAS)),
		},
		hardfork: options.hardfork ?? chosen.hardfork,
		alternates: [],
		reader: createCachedReader(createRpcStateReader(request, header.number)),
		accessList: createAccessListReader(request, header.number),
		warnings,
	}
}
