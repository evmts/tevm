import { decodeFunctionResult } from 'viem'
import { collectAssetChanges } from './collectAssetChanges.js'
import { decodeRevertReason } from './decodeRevertReason.js'
import { defaultSender } from './defaultSender.js'
import { mineCall } from './mineCall.js'
import { netAssetChanges } from './netAssetChanges.js'
import { resolveFunction } from './resolveFunction.js'
import { rpc } from './rpc.js'
import { withSnapshot } from './withSnapshot.js'

/**
 * @typedef {{to?: `0x${string}`, from?: `0x${string}`, data?: `0x${string}`, abi?: ReadonlyArray<unknown>, signature?: string, functionName?: string, args: unknown[], value?: string, gasLimit?: string}} BundleCall
 */

/**
 * Decodes a successful call's return data when the call was described by an ABI.
 *
 * @param {ReturnType<typeof resolveFunction> | undefined} resolved - Resolved function, if any.
 * @param {string | undefined} returnData - Raw return data.
 * @returns {unknown} Decoded output, or undefined.
 */
const decodeOutput = (resolved, returnData) => {
	if (!resolved || !returnData) return undefined
	try {
		return decodeFunctionResult({ ...resolved, data: /** @type {`0x${string}`} */ (returnData) })
	} catch {
		return undefined
	}
}

/**
 * Executes one bundle entry as a mined transaction and summarizes its effects.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {BundleCall} call - Bundle entry.
 * @param {`0x${string}`} sender - Default sender.
 * @param {number} index - Position in the bundle.
 */
const runStep = async (client, call, sender, index) => {
	const resolved = call.data ? undefined : resolveFunction(call.abi, call.signature, call.functionName, call.args)
	const from = call.from ?? sender
	const value = call.value ? BigInt(call.value) : undefined
	const data = call.data ?? /** @type {`0x${string}`} */ (resolved?.data)
	const mined = await mineCall(client, {
		from,
		...(call.to ? { to: call.to } : {}),
		data,
		...(value === undefined ? {} : { value }),
		...(call.gasLimit ? { gas: BigInt(call.gasLimit) } : {}),
	})
	const success = mined.receipt.status === '0x1'
	const recipient = call.to ?? mined.receipt.contractAddress ?? undefined
	const transfers = collectAssetChanges({
		from,
		...(recipient ? { to: recipient } : {}),
		...(value === undefined ? {} : { value }),
		success,
		logs: mined.receipt.logs,
	})
	return {
		index,
		status: success ? 'success' : 'reverted',
		transactionHash: mined.transactionHash,
		blockNumber: BigInt(mined.receipt.blockNumber),
		gasUsed: BigInt(mined.receipt.gasUsed),
		...(mined.receipt.contractAddress ? { contractAddress: mined.receipt.contractAddress } : {}),
		returnData: mined.returnData,
		...(success ? { decodedOutput: decodeOutput(resolved, mined.returnData) } : {}),
		...(success
			? {}
			: {
					revertReason: decodeRevertReason(mined.returnData, call.abi ?? resolved?.abi) ?? mined.callError,
				}),
		logs: mined.receipt.logs.map(({ address, topics, data: logData }) => ({ address, topics, data: logData })),
		assetChanges: transfers,
	}
}

/**
 * Simulates an ordered list of calls as mined transactions, then restores the session.
 * Pending transactions are set aside so the bundle runs alone on the latest block, and come back afterward.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {{calls: BundleCall[], stopOnRevert: boolean}} input - Ordered calls and the revert policy.
 * @returns {Promise<Record<string, unknown>>} Per-call receipts, decoded outputs, transfers, and net asset changes.
 *
 * @example
 * ```js
 * import { simulateBundle } from './simulateBundle.js'
 *
 * const result = await simulateBundle(client, { calls: [{ to, signature: 'mint()', args: [] }], stopOnRevert: false })
 * ```
 */
export const simulateBundle = async (client, input) => {
	const sender = await defaultSender(client)
	const startBlock = BigInt(/** @type {string} */ (await rpc(client, 'eth_blockNumber')))
	const results = await withSnapshot(client, async () => {
		await rpc(client, 'anvil_dropAllTransactions')
		/** @type {Array<Awaited<ReturnType<typeof runStep>>>} */
		const steps = []
		for (const [index, call] of input.calls.entries()) {
			const step = await runStep(client, call, sender, index)
			steps.push(step)
			if (input.stopOnRevert && step.status === 'reverted') break
		}
		return steps
	})
	const transfers = results.flatMap((step) => step.assetChanges)
	return {
		simulatedOnBlock: startBlock,
		stateReverted: true,
		allSucceeded: results.length === input.calls.length && results.every((step) => step.status === 'success'),
		executedCalls: results.length,
		totalGasUsed: results.reduce((sum, step) => sum + step.gasUsed, 0n),
		results,
		netAssetChanges: netAssetChanges(transfers),
	}
}
