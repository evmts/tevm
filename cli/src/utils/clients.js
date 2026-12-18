/**
 * Utilities for handling different client types in the CLI
 */

/**
 * List of action names that are recognized as Viem actions
 * @type {string[]}
 */
const viemActionNames = [
	'createAccessList',
	'createBlockFilter',
	'createContractEventFilter',
	'createEventFilter',
	'estimateFeesPerGas',
	'readContract',
	'estimateGas',
	'getBalance',
	'getBlock',
	'getBlockNumber',
	'getBytecode',
	'getChainId',
	'getEnsAddress',
	'getEnsName',
	'getEnsText',
	'getGasPrice',
	'getStorageAt',
	'getTransaction',
	'getTransactionCount',
	'getTransactionReceipt',
	'multicall',
	'sendRawTransaction',
	'sendTransaction',
	'simulateCalls',
]

/**
 * Determines if the given action name is a Viem action
 * @param {string} actionName - The name of the action
 * @returns {boolean} - True if it's a Viem action, false otherwise
 */
export function isViemAction(actionName) {
	return viemActionNames.includes(actionName)
}

/**
 * Connects a Viem public client to the specified RPC URL and resolves chain metadata.
 * Throws a descriptive error including endpoint context if connection fails.
 *
 * @param {string} rpcUrl - The RPC endpoint URL
 * @returns {Promise<import('viem').PublicClient>} - A configured Viem public client
 */
export const connectViemClient = async (rpcUrl) => {
	try {
		const [viemModule, commonModule] = await Promise.all([import('viem'), import('@tevm/common')])
		const transport = viemModule.http(rpcUrl, { timeout: 30_000 })
		const unconfiguredClient = viemModule.createPublicClient({ transport })
		const chainId = await unconfiguredClient.getChainId()
		const chain = commonModule.getCommonByChainId(chainId)
		const client = viemModule.createPublicClient({
			...(chain ? { chain } : {}),
			transport,
		})
		return /** @type {import('viem').PublicClient} */ (/** @type {unknown} */ (client))
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error)
		throw new Error(`Failed to connect to RPC endpoint ${rpcUrl}: ${message}`)
	}
}

/**
 * Loads a Viem client with the specified RPC URL, returning null if unreachable.
 *
 * @param {string} rpcUrl - The RPC endpoint URL
 * @returns {Promise<import('viem').PublicClient|null>} - A Viem client or null if loading fails
 */
export const loadViemClient = async (rpcUrl) => {
	try {
		return await connectViemClient(rpcUrl)
	} catch {
		return null
	}
}
