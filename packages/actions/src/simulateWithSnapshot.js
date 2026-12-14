import { hexToBigInt } from 'viem'
import { applyStateOverride } from './applyStateOverride.js'
import { getMinedReceipt } from './getMinedReceipt.js'
import { readExecutionRevert } from './readExecutionRevert.js'
import { toRpcTransaction } from './toRpcTransaction.js'
import { traceSimulateTransaction } from './traceSimulateTransaction.js'
import { withSnapshot } from './withSnapshot.js'

/**
 * Preflight at latest, then mine a successful call for its writes and logs.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateOutcome.js').PreparedCall} call
 * @param {boolean} trace
 * @param {readonly string[]} accounts Lowercase node accounts.
 * @returns {Promise<import('./SimulateOutcome.js').SimulateOutcome>}
 */
async function executeCall(client, call, trace, accounts) {
	const transaction = toRpcTransaction(call)
	try {
		await client.request({ method: 'eth_call', params: [transaction, 'latest'] })
	} catch (error) {
		const revert = readExecutionRevert(error)
		if (!revert) throw error
		return {
			success: false,
			returnData: '0x',
			gasUsed: 0n,
			logs: [],
			error: revert,
			preflight: true,
			stateDiff: null,
			callTrace: null,
		}
	}
	const impersonate = !accounts.includes(call.from.toLowerCase())
	if (impersonate) await client.request({ method: 'anvil_impersonateAccount', params: [call.from] })
	try {
		const hash = /** @type {import('viem').Hex} */ (
			await client.request({ method: 'eth_sendTransaction', params: [transaction] })
		)
		const { logs, gasUsed, status } =
			/** @type {{status:string; logs:import('./SimulateResult.js').SimulateLog[]; gasUsed:import('viem').Hex}} */ (
				await getMinedReceipt(client, hash)
			)
		const { failure, ...output } = await traceSimulateTransaction(client, hash, trace)
		const success = status === '0x1'
		return {
			success,
			...output,
			gasUsed: hexToBigInt(gasUsed),
			logs: logs.map(({ address, topics, data }) => ({ address, topics, data })),
			...(!success && { error: { message: failure ?? 'execution reverted', data: output.returnData ?? '0x' } }),
		}
	} finally {
		if (impersonate) await client.request({ method: 'anvil_stopImpersonatingAccount', params: [call.from] })
	}
}

/**
 * Mine calls in a reverted snapshot with exclusive node access. Preflight reverts report zero gas.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {readonly import('./SimulateOutcome.js').PreparedCall[]} calls
 * @param {Record<string, import('./normalizeStateOverride.js').AccountOverride> | undefined} stateOverride
 * @param {boolean} trace Include mined transaction traces and diffs.
 * @returns {Promise<import('./SimulateOutcome.js').SimulateOutcome[]>}
 */
export async function simulateWithSnapshot(client, calls, stateOverride, trace) {
	if (Object.values(stateOverride ?? {}).some((account) => account.state !== undefined))
		throw new Error('Full storage replacement (state) requires eth_simulateV1')
	const accounts = /** @type {string[]} */ (await client.request({ method: 'eth_accounts' })).map((account) =>
		account.toLowerCase(),
	)
	return withSnapshot(client, async () => {
		if (stateOverride !== undefined) await applyStateOverride(client, stateOverride)
		/** @type {import('./SimulateOutcome.js').SimulateOutcome[]} */
		const outcomes = []
		for (const call of calls) outcomes.push(await executeCall(client, call, trace, accounts))
		return outcomes
	})
}
