/** Header fields that the engine hashes, so `BLOCKHASH` returns the value from the chain. */
const FIELDS = /** @type {const} */ ([
	'parentHash',
	'sha3Uncles',
	'miner',
	'stateRoot',
	'transactionsRoot',
	'receiptsRoot',
	'logsBloom',
	'difficulty',
	'number',
	'gasLimit',
	'gasUsed',
	'timestamp',
	'extraData',
	'mixHash',
	'nonce',
	'baseFeePerGas',
	'withdrawalsRoot',
	'blobGasUsed',
	'excessBlobGas',
	'parentBeaconBlockRoot',
	'requestsHash',
	'blockAccessListHash',
])

/**
 * Keeps the header fields of a JSON-RPC block and drops everything else, such as the transaction list.
 *
 * @param {Record<string, any>} block - JSON-RPC block.
 * @returns {Record<string, import('viem').Hex>} Header fields.
 *
 * @example
 * ```js
 * import { pickParentHeader } from './pickParentHeader.js'
 *
 * const parent = pickParentHeader(await request('eth_getBlockByNumber', ['0x1', false]))
 * ```
 */
export const pickParentHeader = (block) =>
	Object.fromEntries(FIELDS.filter((field) => typeof block[field] === 'string').map((field) => [field, block[field]]))
