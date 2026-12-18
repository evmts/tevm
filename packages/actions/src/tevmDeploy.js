import { encodeDeployData } from 'viem'
import { tevmCall } from './tevmCall.js'

/**
 * Submit contract creation through ZEVM, requiring a successful mined receipt unless explicitly queued.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./TevmActions.js').DeployParams} params
 * @returns {Promise<import('./TevmActions.js').CallResult & {createdAddress?: import('viem').Address}>}
 */
export async function tevmDeploy(client, params) {
	if (
		('to' in params && params.to !== undefined) ||
		('data' in params && params.data !== undefined) ||
		('code' in params && params.code !== undefined)
	) {
		throw new TypeError(
			'Contract deployment accepts creation bytecode and constructor arguments. Omit to, data and code.',
		)
	}
	const result = await tevmCall(client, {
		...params,
		data: encodeDeployData({ abi: params.abi ?? [], bytecode: params.bytecode, args: params.args ?? [] }),
		addToBlockchain: params.addToBlockchain ?? !params.addToMempool,
	})
	const receipt = /** @type {{contractAddress?: import('viem').Address} | null | undefined} */ (result.receipt)
	return { ...result, ...(receipt?.contractAddress ? { createdAddress: receipt.contractAddress } : {}) }
}
