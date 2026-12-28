import { toHex } from 'viem'
import { createAccessListReader } from './createAccessListReader.js'
import { createCachedReader } from './createCachedReader.js'
import { createRpcStateReader } from './createRpcStateReader.js'
import { hardforkForBlock } from './hardforkForBlock.js'
import { loadAuthorization } from './loadAuthorization.js'
import { pickParentHeader } from './pickParentHeader.js'

/**
 * @typedef {{status: string, gasUsed: string, effectiveGasPrice?: string, from: string, to?: string | null, logs: Array<{address: string, topics: string[], data: string}>}} Receipt
 * @typedef {{load: () => Promise<import('./types.js').ReplayTransaction>, addresses: Set<string>}} EarlierTransaction
 * @typedef {{
 *   chainId: number,
 *   block: import('./types.js').BlockEnvironment,
 *   transaction: import('./types.js').ReplayTransaction,
 *   transactionHash?: import('viem').Hex,
 *   hardfork: string,
 *   alternates: string[],
 *   reader: ReturnType<typeof createCachedReader>,
 *   accessList: ReturnType<typeof createAccessListReader>,
 *   receipt?: Receipt,
 *   loadEarlier?: () => Promise<EarlierTransaction[]>,
 *   warnings: string[]
 * }} ReplayCase
 */

/** @param {any} tx @param {Receipt} [receipt] @returns {import('./types.js').ReplayTransaction} */
const toReplayTransaction = (tx, receipt) => ({
	from: tx.from,
	...(tx.to ? { to: tx.to } : {}),
	data: tx.input,
	value: tx.value,
	gas: tx.gas,
	gasPrice: receipt?.effectiveGasPrice ?? tx.gasPrice ?? '0x0',
	...(tx.accessList?.length ? { accessList: tx.accessList } : {}),
})

/**
 * Converts a JSON-RPC block into the values a contract can read.
 * @param {any} header - JSON-RPC block.
 * @param {any} parent - JSON-RPC block before it.
 * @returns {import('./types.js').BlockEnvironment} Block environment.
 * @example
 * ```js
 * import { toBlockEnvironment } from './loadTransactionCase.js'
 *
 * const block = toBlockEnvironment(header, parent)
 * ```
 */
export const toBlockEnvironment = (header, parent) => ({
	number: header.number,
	timestamp: header.timestamp,
	coinbase: header.miner,
	gasLimit: header.gasLimit,
	baseFeePerGas: header.baseFeePerGas ?? '0x0',
	prevRandao: header.mixHash ?? `0x${'0'.repeat(64)}`,
	parentHash: header.parentHash,
	parent: pickParentHeader(parent),
})

/**
 * Loads a mined transaction, its block and its receipt, and prepares lazy access to the state before the block.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {import('viem').Hex} hash - Transaction hash.
 * @param {string} [hardfork] - Fork override.
 * @returns {Promise<ReplayCase>} Replay case.
 *
 * @example
 * ```js
 * import { createRpcRequester } from './createRpcRequester.js'
 * import { loadTransactionCase } from './loadTransactionCase.js'
 *
 * const replayCase = await loadTransactionCase(createRpcRequester('http://127.0.0.1:8545'), hash)
 * ```
 */
export const loadTransactionCase = async (request, hash, hardfork) => {
	const [chainIdHex, tx, receipt] = await Promise.all([
		request('eth_chainId', []),
		request('eth_getTransactionByHash', [hash]),
		request('eth_getTransactionReceipt', [hash]).catch(() => null),
	])
	if (!tx)
		throw new Error(`Transaction ${hash} was not found on chain ${Number(chainIdHex)}. Check the hash and the RPC URL.`)
	if (!receipt || !tx.blockNumber) throw new Error(`Transaction ${hash} is not mined yet.`)
	const index = Number(tx.transactionIndex)
	if (BigInt(tx.blockNumber) === 0n) throw new Error('Transactions in the genesis block cannot be replayed.')
	const parentNumber = toHex(BigInt(tx.blockNumber) - 1n)
	const [header, parent] = await Promise.all([
		request('eth_getBlockByNumber', [tx.blockNumber, false]),
		request('eth_getBlockByNumber', [parentNumber, false]),
	])
	if (!header || header.hash !== tx.blockHash || parent?.hash !== header.parentHash)
		throw new Error('The block changed while it was loading. Try again.')
	/** @type {string[]} */
	const warnings = []
	const reader = createCachedReader(createRpcStateReader(request, parentNumber))
	/** @param {any} mined @param {Receipt} [minedReceipt] */
	const convert = async (mined, minedReceipt) => {
		const authorization = await loadAuthorization(mined, Number(chainIdHex), reader)
		return { ...toReplayTransaction(mined, minedReceipt), ...(authorization ? { authorization } : {}) }
	}
	const chosen = hardforkForBlock(Number(chainIdHex), header)
	const loadEarlier = async () => {
		const [full, receipts] = await Promise.all([
			request('eth_getBlockByNumber', [tx.blockNumber, true]),
			request('eth_getBlockReceipts', [tx.blockNumber]).catch(() => []),
		])
		return /** @type {any[]} */ (full.transactions).slice(0, index).map((earlier, position) => {
			const mined = receipts[position]?.transactionHash === earlier.hash ? receipts[position] : undefined
			return {
				load: () => convert(earlier, mined),
				addresses: new Set(
					[
						earlier.from,
						earlier.to,
						mined?.contractAddress,
						...(mined?.logs ?? []).map((/** @type {any} */ log) => log.address),
					]
						.filter(Boolean)
						.map((address) => address.toLowerCase()),
				),
			}
		})
	}
	return {
		chainId: Number(chainIdHex),
		block: toBlockEnvironment(header, parent),
		transaction: await convert(tx, receipt),
		transactionHash: hash,
		hardfork: hardfork ?? chosen.hardfork,
		alternates: hardfork ? [] : chosen.alternates,
		reader,
		accessList: createAccessListReader(request, parentNumber),
		receipt,
		...(index > 0 ? { loadEarlier } : {}),
		warnings,
	}
}
