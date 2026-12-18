import { toHex } from 'viem'
import { prefundReplay } from './prefundReplay.js'
import { rpc } from './rpc.js'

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
 * Picks a gas limit: the caller's, then an estimate, then the latest block limit for reverting calls.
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
		return block.gasLimit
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
 * @param {boolean} [includeTrace] Require the full call tree for trace replay.
 * @returns {Promise<{transactionHash: `0x${string}`, receipt: RpcReceipt, returnData: string | null, callError: string | undefined, frame: unknown}>}
 *   The receipt and transaction trace output. Null output means the backend cannot supply the frame.
 *
 * @example
 * ```js
 * import { mineCall } from './mineCall.js'
 * import { withSnapshot } from './withSnapshot.js'
 *
 * const { receipt } = await withSnapshot(client, () => mineCall(client, { from, to, data }))
 * ```
 */
export const mineCall = async (client, call, includeTrace = false) => {
	const params = toRpcCall(call)
	const gas = await chooseGas(client, params)
	const fees = await prefundReplay(client, call.from, gas)
	await rpc(client, 'anvil_impersonateAccount', [call.from])
	const transaction = { ...params, gas, gasPrice: fees.gasPrice }
	const transactionHash = /** @type {`0x${string}`} */ (await rpc(client, 'eth_sendTransaction', [transaction]))
	await rpc(client, 'evm_mine')
	const receipt = /** @type {RpcReceipt | null} */ (await rpc(client, 'eth_getTransactionReceipt', [transactionHash]))
	if (!receipt) throw new Error(`Transaction ${transactionHash} was not mined`)
	const tracerConfig = includeTrace ? { withLog: true } : { onlyTopCall: true }
	const frame = /** @type {{type?:string,output?:string,error?:string} | null} */ (
		await rpc(client, 'debug_traceTransaction', [transactionHash, { tracer: 'callTracer', tracerConfig }]).catch(
			(error) => {
				if (includeTrace) throw error
				return null
			},
		)
	)
	// ZEVM omits the output field for empty bytes. A missing frame means the output is unknown.
	const output = frame?.output ?? (typeof frame?.type === 'string' ? '0x' : null)
	const returnData = typeof output === 'string' && /^0x(?:[\da-fA-F]{2})*$/.test(output) ? output : null
	await fees.settle(receipt)
	return { transactionHash, receipt, returnData, callError: frame?.error, frame }
}
