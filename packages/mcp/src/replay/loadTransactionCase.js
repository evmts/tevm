import { toHex } from 'viem'
import { createAccessListReader } from './createAccessListReader.js'
import { createCachedReader } from './createCachedReader.js'
import { createRpcStateReader } from './createRpcStateReader.js'
import { createTracedReader } from './createTracedReader.js'
import { hardforkForBlock } from './hardforkForBlock.js'
import { loadAuthorization } from './loadAuthorization.js'
import { loadReportedCalls } from './loadReportedCalls.js'
import { pickParentHeader } from './pickParentHeader.js'

/**
 * @typedef {{status: string, gasUsed: string, effectiveGasPrice?: string, from: string, to?: string | null, gasUsedForL1?: string, logs: Array<{address: string, topics: string[], data: string}>}} Receipt
 * @typedef {{load: () => Promise<import('./types.js').MinedTransaction>, addresses: Set<string>}} EarlierTransaction
 * @typedef {{
 *   chainId: number,
 *   block: import('./types.js').BlockEnvironment,
 *   transaction: import('./types.js').MinedTransaction,
 *   transactionHash?: import('viem').Hex,
 *   hardfork: string,
 *   alternates: string[],
 *   reader: ReturnType<typeof createCachedReader>,
 *   accessList: ReturnType<typeof createAccessListReader>,
 *   receipt?: Receipt,
 *   postingGas?: bigint,
 *   loadEarlier?: () => Promise<EarlierTransaction[]>,
 *   loadTraced?: () => Promise<ReturnType<typeof createCachedReader> | undefined>,
 *   loadReportedCalls?: () => ReturnType<typeof loadReportedCalls>,
 *   warnings: string[]
 * }} ReplayCase
 */

/** @param {any} tx @param {Receipt} [receipt] @returns {import('./types.js').MinedTransaction} */
const toReplayTransaction = (tx, receipt) => ({
	from: tx.from,
	...(tx.to ? { to: tx.to } : {}),
	data: tx.input,
	value: tx.value,
	// Arbitrum takes its posting charge out of the gas limit before the call starts.
	gas: toHex(BigInt(tx.gas) - BigInt(receipt?.gasUsedForL1 ?? 0)),
	gasPrice: receipt?.effectiveGasPrice ?? tx.gasPrice ?? '0x0',
	...(tx.accessList?.length ? { accessList: tx.accessList } : {}),
	...(tx.blobVersionedHashes?.length ? { blobVersionedHashes: tx.blobVersionedHashes } : {}),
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
export const toBlockEnvironment = (header, parent) => {
	const block = {
		number: header.number,
		timestamp: header.timestamp,
		coinbase: header.miner,
		gasLimit: header.gasLimit,
		baseFeePerGas: header.baseFeePerGas ?? '0x0',
		prevRandao: header.mixHash ?? `0x${'0'.repeat(64)}`,
		parentHash: header.parentHash,
		parent: pickParentHeader(parent),
	}
	const seen = BigInt(header.l1BlockNumber ?? 0)
	if (seen === 0n) return block
	// On Arbitrum, contracts read the number of the parent chain's block, and the random value is always 1.
	return {
		...block,
		number: toHex(seen),
		height: header.number,
		prevRandao: toHex(1n, { size: 32 }),
		parent: { ...block.parent, number: toHex(seen - 1n) },
	}
}

/**
 * Reads a receipt from the receipts of its block. Some public endpoints refuse single receipts and serve these.
 * @param {(method: string, params: unknown[]) => Promise<any>} request
 * @param {any} tx
 * @returns {Promise<Receipt | undefined>}
 */
const receiptFromBlock = async (request, tx) => {
	const receipts = await request('eth_getBlockReceipts', [tx.blockNumber]).catch(() => undefined)
	return Array.isArray(receipts) ? receipts.find((item) => item?.transactionHash === tx.hash) : undefined
}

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
	/** @type {unknown} */
	let refusal
	const [chainIdHex, tx, single] = await Promise.all([
		request('eth_chainId', []),
		request('eth_getTransactionByHash', [hash]),
		request('eth_getTransactionReceipt', [hash]).catch((error) => {
			refusal = error
		}),
	])
	if (!tx)
		throw new Error(`Transaction ${hash} was not found on chain ${Number(chainIdHex)}. Check the hash and the RPC URL.`)
	if (!tx.blockNumber) throw new Error(`Transaction ${hash} is not mined yet.`)
	const receipt = single ?? (await receiptFromBlock(request, tx))
	if (!receipt)
		throw new Error(
			`The endpoint did not return the receipt of ${hash}${refusal instanceof Error ? `. ${refusal.message}` : ''}. Try another RPC URL.`,
		)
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
		const signed = await loadAuthorization(mined, Number(chainIdHex))
		return { ...toReplayTransaction(mined, minedReceipt), ...(signed ? { signed } : {}) }
	}
	const chosen = hardforkForBlock(Number(chainIdHex), header)
	const loadEarlier = async () => {
		const [full, receipts] = await Promise.all([
			request('eth_getBlockByNumber', [tx.blockNumber, true]),
			request('eth_getBlockReceipts', [tx.blockNumber]).catch(() => []),
		])
		const before = /** @type {any[]} */ (full.transactions).slice(0, index).map(async (earlier, position) => {
			const mined = receipts[position]?.transactionHash === earlier.hash ? receipts[position] : undefined
			// An authorization changes the code of an account that the transaction itself may never call.
			const signed = await loadAuthorization(earlier, Number(chainIdHex))
			return {
				load: () => convert(earlier, mined),
				addresses: new Set(
					[
						earlier.from,
						earlier.to,
						...(signed?.entries ?? []).map((entry) => entry.signer),
						mined?.contractAddress,
						...(mined?.logs ?? []).map((/** @type {any} */ log) => log.address),
					]
						.filter(Boolean)
						.map((address) => address.toLowerCase()),
				),
			}
		})
		return Promise.all(before)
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
		postingGas: BigInt(receipt.gasUsedForL1 ?? 0),
		...(index > 0 ? { loadEarlier } : {}),
		loadTraced: async () => {
			const traced = await createTracedReader(request, hash, reader, header.miner)
			return traced && createCachedReader(traced)
		},
		loadReportedCalls: () => loadReportedCalls(request, hash),
		warnings,
	}
}
