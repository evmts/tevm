import { toHex } from 'viem'
import { prefundReplay } from './prefundReplay.js'
import { rpc } from './rpc.js'

/** EIP-7825 Osaka per-transaction gas limit cap. */
const OSAKA_TX_GAS_CAP = 16_777_216n

/**
 * @typedef {{from: `0x${string}`, to?: `0x${string}`, data: `0x${string}`, value?: bigint, gas?: bigint}} CallRequest
 * @typedef {{status: string, gasUsed: string, effectiveGasPrice?: string, contractAddress?: string | null, blockNumber: string, logs: Array<{address: string, topics: string[], data: string}>}} RpcReceipt
 */

/**
 * Converts a call request into JSON-RPC transaction fields.
 *
 * @param {CallRequest} call - Call request.
 * @returns {Record<string, string>} JSON-RPC call object.
 */
const toRpcCall = (call) => ({
	from: call.from,
	...(call.to ? { to: call.to } : {}),
	data: call.data,
	...(call.value === undefined ? {} : { value: toHex(call.value) }),
	...(call.gas === undefined ? {} : { gas: toHex(call.gas) }),
})

/**
 * Picks a gas limit: the caller's, then an estimate, then `min(block.gasLimit, EIP-7825 cap)` for reverting calls.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {Record<string, string>} params - JSON-RPC call object.
 * @returns {Promise<string>} Hex gas limit.
 */
const chooseGas = async (client, params) => {
	if (params['gas']) return params['gas']
	try {
		return /** @type {string} */ (await rpc(client, 'eth_estimateGas', [params]))
	} catch {
		const block = /** @type {{gasLimit: string}} */ (await rpc(client, 'eth_getBlockByNumber', ['latest', false]))
		const limit = BigInt(block.gasLimit)
		return toHex(limit > OSAKA_TX_GAS_CAP ? OSAKA_TX_GAS_CAP : limit)
	}
}

/**
 * Executes one call as a real transaction in its own mined block.
 * The replay is fee-free (see `prefundReplay`), so senders without ETH work and balances move only by
 * value transfers and contract effects. The caller owns isolation: wrap this in `withSnapshot` so the
 * session is restored.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {CallRequest} call - Call to execute. The sender is impersonated.
 * @returns {Promise<{transactionHash: `0x${string}`, receipt: RpcReceipt, returnData: string | undefined, callError: string | undefined}>}
 *   The mined receipt and the return or revert data observed by a preceding `eth_call`.
 *
 * @example
 * ```js
 * import { mineCall } from './mineCall.js'
 * import { withSnapshot } from './withSnapshot.js'
 *
 * const { receipt } = await withSnapshot(client, () => mineCall(client, { from, to, data }))
 * ```
 */
export const mineCall = async (client, call) => {
	const params = toRpcCall(call)
	/** @type {string | undefined} */
	let returnData
	/** @type {string | undefined} */
	let callError
	try {
		returnData = /** @type {string} */ (await rpc(client, 'eth_call', [params, 'latest']))
	} catch (error) {
		const failure = /** @type {{data?: unknown, message?: string}} */ (error)
		returnData = typeof failure.data === 'string' ? failure.data : undefined
		callError = String(failure.message ?? error).split('\n')[0]
	}
	const gas = await chooseGas(client, params)
	const fees = await prefundReplay(client, call.from, gas)
	await rpc(client, 'anvil_impersonateAccount', [call.from])
	const transaction = { ...params, gas, gasPrice: fees.gasPrice }
	const transactionHash = /** @type {`0x${string}`} */ (await rpc(client, 'eth_sendTransaction', [transaction]))
	await rpc(client, 'evm_mine')
	const receipt = /** @type {RpcReceipt | null} */ (await rpc(client, 'eth_getTransactionReceipt', [transactionHash]))
	if (!receipt) throw new Error(`Transaction ${transactionHash} was not mined`)
	await fees.settle(receipt)
	return { transactionHash, receipt, returnData, callError }
}
