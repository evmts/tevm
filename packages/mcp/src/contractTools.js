import { decodeFunctionResult, getContractAddress, toHex } from 'viem'
import { coerceAbiValue } from './coerceAbiValue.js'
import { compileSolidity } from './compileSolidity.js'
import { decodeRevertReason } from './decodeRevertReason.js'
import { defaultSender } from './defaultSender.js'
import { resolveFunction } from './resolveFunction.js'
import { rpc } from './rpc.js'
import { toJsonValue } from './toJsonValue.js'

/**
 * @typedef {ReturnType<typeof import('./createSessionManager.js').createSessionManager>} Sessions
 * @typedef {{session: string, address: `0x${string}`, abi?: ReadonlyArray<unknown>, signature?: string, functionName?: string, args: unknown[], from?: `0x${string}`, value?: string, gasLimit?: string}} ContractInput
 * @typedef {{session: string, bytecode?: `0x${string}`, source?: string, contractName?: string, abi?: ReadonlyArray<Record<string, unknown>>, args: unknown[], from?: `0x${string}`, gasLimit?: string, optimize: boolean}} DeployInput
 */

/**
 * Reads a contract function, or adds a state-changing call to the txpool.
 *
 * @param {'call' | 'send'} mode - Read with eth_call or queue a transaction.
 * @param {ContractInput} args - Validated tool input.
 * @param {Sessions} sessions - Session manager.
 */
const runContract = (mode, args, sessions) =>
	sessions.withSession(args.session, async (client) => {
		const resolved = resolveFunction(args.abi, args.signature, args.functionName, args.args)
		const from = mode === 'send' ? (args.from ?? (await defaultSender(client))) : args.from
		const call = {
			to: args.address,
			data: resolved.data,
			...(from ? { from } : {}),
			...(args.value ? { value: BigInt(args.value) } : {}),
			...(args.gasLimit ? { gas: BigInt(args.gasLimit) } : {}),
		}
		try {
			if (mode === 'call') {
				const { rawData } = await client.tevmCall(call)
				return toJsonValue({ rawOutput: rawData, decodedOutput: decodeFunctionResult({ ...resolved, data: rawData }) })
			}
			// A caller-supplied limit is not an estimate: report it as `gasLimit` and skip eth_estimateGas.
			const estimateParams = {
				to: call.to,
				data: call.data,
				...(from ? { from } : {}),
				...(call.value === undefined ? {} : { value: toHex(call.value) }),
			}
			const gas =
				call.gas !== undefined
					? { gasLimit: call.gas }
					: { estimatedGas: BigInt(/** @type {string} */ (await rpc(client, 'eth_estimateGas', [estimateParams]))) }
			const { txHash, rawData } = await client.tevmCall({ ...call, addToMempool: true })
			return toJsonValue({ txHash, rawOutput: rawData, ...gas })
		} catch (error) {
			const reason = decodeRevertReason(/** @type {{data?: unknown}} */ (error)?.data, args.abi)
			if (reason) throw new Error(reason, { cause: error })
			throw error
		}
	})

/**
 * Deploys bytecode or compiled Solidity into the txpool and predicts the contract address.
 *
 * @param {DeployInput} args - Validated tool input.
 * @param {Sessions} sessions - Session manager.
 */
const deployContract = (args, sessions) =>
	sessions.withSession(args.session, async (client) => {
		const artifact = !args.bytecode && args.source ? compileSolidity({ ...args, source: args.source }) : undefined
		const selectedAbi = args.abi ?? artifact?.abi ?? []
		const bytecode = args.bytecode ?? artifact?.bytecode
		if (!bytecode) throw new Error('Provide bytecode or Solidity source')
		const constructorEntry = selectedAbi.find((item) => item['type'] === 'constructor')
		const inputs = /** @type {Array<import('./coerceAbiValue.js').AbiParameter> | undefined} */ (
			constructorEntry?.['inputs']
		)
		let result
		try {
			result = await client.tevmDeploy({
				bytecode,
				abi: /** @type {import('viem').Abi} */ (selectedAbi),
				args: args.args.map((value, index) => coerceAbiValue(value, inputs?.[index] ?? { type: '' })),
				...(args.from ? { from: args.from } : {}),
				...(args.gasLimit ? { gas: BigInt(args.gasLimit) } : {}),
				addToMempool: true,
			})
		} catch (error) {
			const reason = decodeRevertReason(/** @type {{data?: unknown}} */ (error)?.data, selectedAbi)
			if (reason) throw new Error(reason, { cause: error })
			throw error
		}
		if (!result.txHash) throw new Error('Deployment did not return a transaction hash')
		const tx = /** @type {{from: `0x${string}`; nonce: string; gas: string} | null} */ (
			await rpc(client, 'eth_getTransactionByHash', [result.txHash])
		)
		if (!tx) throw new Error(`Deployment transaction ${result.txHash} was not found by eth_getTransactionByHash`)
		return toJsonValue({
			contractAddress: getContractAddress({ from: tx.from, nonce: BigInt(tx.nonce) }),
			transactionHash: result.txHash,
			gasLimit: BigInt(tx.gas),
			abi: selectedAbi,
		})
	})

/**
 * MCP handlers for contract reads, writes, and deployments.
 *
 * @type {Record<string, (args: never, sessions: Sessions) => Promise<unknown>>}
 *
 * @example
 * ```js
 * import { contractTools } from './contractTools.js'
 *
 * await contractTools.evm_call_contract({ session, address, signature: 'value()', args: [] }, sessions)
 * ```
 */
export const contractTools = {
	evm_call_contract: (/** @type {ContractInput} */ args, sessions) => runContract('call', args, sessions),
	evm_send_transaction: (/** @type {ContractInput} */ args, sessions) => runContract('send', args, sessions),
	evm_deploy_contract: deployContract,
}
