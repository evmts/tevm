import { decodeFunctionResult, encodeFunctionData } from 'viem'
import { readTransactionOutput } from './readTransactionOutput.js'
import { tevmCall } from './tevmCall.js'

/**
 * ABI-encode a native call and decode its result. For a mined transaction, `rawData` and `data` hold what that
 * transaction returned. A successful receipt can still carry `false`. `data` is absent while a transaction is pending,
 * and when the backend cannot trace it or its output does not match the ABI.
 * @template {import('viem').Abi} TAbi
 * @template {import('viem').ContractFunctionName<TAbi>} TName
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {Omit<import('./TevmActions.js').CallParams, 'to' | 'data'> & {abi: TAbi, functionName: TName, args?: import('viem').ContractFunctionArgs<TAbi, 'pure' | 'view' | 'nonpayable' | 'payable', TName>, to?: import('viem').Address, address?: import('viem').Address}} params
 * @returns {Promise<import('./TevmActions.js').CallResult & {data?: import('viem').ContractFunctionReturnType<TAbi, 'pure' | 'view' | 'nonpayable' | 'payable', TName>}>}
 */
export const tevmContract = async (client, params) => {
	const to = params.to ?? params.address
	if (to === undefined && params.code === undefined) throw new TypeError('A contract address is required')
	const result = await tevmCall(client, {
		...params,
		...(to === undefined ? {} : { to }),
		data: encodeFunctionData(/** @type {import('viem').EncodeFunctionDataParameters} */ (params)),
	})
	/** @param {import('viem').Hex} data */
	const decode = (data) =>
		/** @type {import('viem').ContractFunctionReturnType<TAbi, 'pure' | 'view' | 'nonpayable' | 'payable', TName>} */ (
			decodeFunctionResult(
				/** @type {import('viem').DecodeFunctionResultParameters} */ ({
					abi: params.abi,
					functionName: params.functionName,
					args: params.args,
					data,
				}),
			)
		)
	if (!result.txHash) return { ...result, data: decode(result.rawData) }
	if (result.receipt === undefined) return result
	const rawData = await readTransactionOutput(client, result.txHash)
	if (rawData === undefined) return result
	try {
		return { ...result, rawData, data: decode(rawData) }
	} catch {
		// The transaction is committed. Return its hash and bytes instead of an ABI error.
		return { ...result, rawData }
	}
}
