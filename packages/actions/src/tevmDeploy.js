import { encodeDeployData } from 'viem'
import { tevmCall } from './tevmCall.js'

/**
 * Submit contract creation through ZEVM, requiring a successful mined receipt unless explicitly queued.
 * Rejects `to`, `data`, and `code` so deployments cannot silently turn into calls or code overrides.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./TevmActions.js').DeployParams} params
 * @returns {Promise<import('./TevmActions.js').CallResult & {createdAddress?: import('viem').Address}>}
 */
export async function tevmDeploy(client, params) {
	const raw = /** @type {Record<string, unknown>} */ (params)
	if (raw['to'] !== undefined) throw new TypeError('tevmDeploy creates a contract and cannot accept `to`')
	if (raw['data'] !== undefined)
		throw new TypeError('tevmDeploy encodes initcode from `bytecode` and cannot accept `data`')
	if (raw['code'] !== undefined) throw new TypeError('tevmDeploy creates a contract and cannot accept runtime `code`')
	const result = await tevmCall(client, {
		...params,
		data: encodeDeployData({ abi: params.abi ?? [], bytecode: params.bytecode, args: params.args ?? [] }),
		addToBlockchain: params.addToBlockchain ?? !params.addToMempool,
	})
	const receipt = /** @type {{contractAddress?: import('viem').Address} | null | undefined} */ (result.receipt)
	return { ...result, ...(receipt?.contractAddress ? { createdAddress: receipt.contractAddress } : {}) }
}
