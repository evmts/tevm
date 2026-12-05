import { hexToBigInt } from 'viem'
import { applyStateOverride } from './applyStateOverride.js'
import { isExecutionRevert } from './isExecutionRevert.js'
import { tevmCall } from './tevmCall.js'
import { toRpcTransaction } from './toRpcTransaction.js'
import { traceSimulateCall } from './traceSimulateCall.js'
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
	const traced = trace ? await traceSimulateCall(client, call, 'latest') : undefined
	const traces = { stateDiff: traced?.stateDiff ?? null, callTrace: traced?.callTrace ?? null }
	/** @type {import('viem').Hex} */
	let returnData
	try {
		returnData = /** @type {import('viem').Hex} */ (
			await client.request({ method: 'eth_call', params: [toRpcTransaction(call), 'latest'] })
		)
	} catch (error) {
		if (!isExecutionRevert(error)) throw error
		const { message, data } = /** @type {{message: string; data?: import('viem').Hex}} */ (error)
		return {
			success: false,
			returnData: '0x',
			gasUsed: 0n,
			logs: [],
			error: { message, data: typeof data === 'string' && /^0x(?:[\da-fA-F]{2})*$/.test(data) ? data : '0x' },
			...traces,
		}
	}
	const impersonate = !accounts.includes(call.from.toLowerCase())
	if (impersonate) await client.request({ method: 'anvil_impersonateAccount', params: [call.from] })
	try {
		const { receipt } = await tevmCall(client, { ...call, addToBlockchain: true })
		const { logs, gasUsed } =
			/** @type {{logs: import('./SimulateResult.js').SimulateLog[]; gasUsed: import('viem').Hex}} */ (receipt)
		const events = logs.map(({ address, topics, data }) => ({ address, topics, data }))
		return { success: true, returnData, gasUsed: hexToBigInt(gasUsed), logs: events, ...traces }
	} finally {
		if (impersonate) await client.request({ method: 'anvil_stopImpersonatingAccount', params: [call.from] })
	}
}

/**
 * Mine calls in a reverted snapshot with exclusive node access. Preflight reverts report zero gas.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {readonly import('./SimulateOutcome.js').PreparedCall[]} calls
 * @param {Record<string, import('./normalizeStateOverride.js').AccountOverride> | undefined} stateOverride
 * @param {boolean} trace Trace each call before executing it.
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
