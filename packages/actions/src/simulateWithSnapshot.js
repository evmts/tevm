import { hexToBigInt } from 'viem'
import { applyStateOverride } from './applyStateOverride.js'
import { readExecutionRevert, readRpcErrorCode } from './readExecutionRevert.js'
import { tevmCall } from './tevmCall.js'
import { toRpcTransaction } from './toRpcTransaction.js'
import { traceSimulateCall } from './traceSimulateCall.js'
import { withSnapshot } from './withSnapshot.js'

/**
 * Run a callback while impersonating `from` when it is not a managed node account, preserving
 * any callback error via `AggregateError` if `anvil_stopImpersonatingAccount` fails.
 * @template T
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Address} from
 * @param {readonly string[]} accounts
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
async function withImpersonation(client, from, accounts, run) {
	const impersonate = !accounts.includes(from.toLowerCase())
	if (impersonate) {
		const started = await client.request({ method: 'anvil_impersonateAccount', params: [from] })
		if (started === false) throw new Error(`anvil_impersonateAccount rejected ${from}`)
	}
	/** @type {{ ok: true; value: T } | { ok: false; error: unknown }} */
	let outcome
	try {
		outcome = { ok: true, value: await run() }
	} catch (error) {
		outcome = { ok: false, error }
	}
	if (impersonate) {
		try {
			const stopped = await client.request({ method: 'anvil_stopImpersonatingAccount', params: [from] })
			if (stopped === false) throw new Error(`anvil_stopImpersonatingAccount rejected ${from}`)
		} catch (stopError) {
			if (!outcome.ok) throw new AggregateError([outcome.error, stopError], 'Failed to stop account impersonation')
			throw stopError
		}
	}
	if (!outcome.ok) throw outcome.error
	return outcome.value
}

/**
 * Preflight at latest, then mine a successful call for its writes and logs.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateOutcome.js').PreparedCall} call
 * @param {{ enabled: boolean }} traceState
 * @param {readonly string[]} accounts Lowercase node accounts.
 * @returns {Promise<import('./SimulateOutcome.js').SimulateOutcome>}
 */
async function executeCall(client, call, traceState, accounts) {
	const traced = traceState.enabled ? await traceSimulateCall(client, call, 'latest', undefined, traceState) : undefined
	const traces = {
		stateDiff: null,
		callTrace: null,
		inspection: traced ? { source: /** @type {const} */ ('replay'), executionId: null, ...traced } : null,
	}
	/** @type {import('viem').Hex} */
	let returnData
	try {
		returnData = /** @type {import('viem').Hex} */ (
			await client.request({ method: 'eth_call', params: [toRpcTransaction(call), 'latest'] })
		)
	} catch (error) {
		const revert = readExecutionRevert(error, { includeHalts: true })
		if (!revert) throw error
		return {
			success: false,
			returnData: revert.data,
			gasUsed: 0n,
			logs: [],
			error: { message: revert.message, data: revert.data },
			...traces,
		}
	}
	return withImpersonation(client, call.from, accounts, async () => {
		try {
			const { receipt } = await tevmCall(client, { ...call, addToBlockchain: true })
			const { logs, gasUsed } =
				/** @type {{logs: import('./SimulateResult.js').SimulateLog[]; gasUsed: import('viem').Hex}} */ (receipt)
			const events = logs.map(({ address, topics, data }) => ({ address, topics, data }))
			return { success: true, returnData, gasUsed: hexToBigInt(gasUsed), logs: events, ...traces }
		} catch (error) {
			const revertedReceipt = /** @type {{ receipt?: { gasUsed?: import('viem').Hex } } | null} */ (error)?.receipt
			if (revertedReceipt && typeof revertedReceipt === 'object') {
				const gasUsed = typeof revertedReceipt.gasUsed === 'string' ? hexToBigInt(revertedReceipt.gasUsed) : 0n
				const revert = readExecutionRevert(error, { includeHalts: true })
				return {
					success: false,
					returnData: revert?.data ?? '0x',
					gasUsed,
					logs: [],
					error: { message: revert?.message ?? 'execution reverted', data: revert?.data ?? '0x' },
					...traces,
				}
			}
			const revert = readExecutionRevert(error, { includeHalts: true })
			if (!revert) throw error
			return {
				success: false,
				returnData: revert.data,
				gasUsed: 0n,
				logs: [],
				error: { message: revert.message, data: revert.data },
				...traces,
			}
		}
	})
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
	const traceState = { enabled: trace }
	return withSnapshot(client, async () => {
		try {
			await client.request({ method: 'anvil_dropAllTransactions' })
		} catch (error) {
			if (readRpcErrorCode(error) !== -32601) throw error
		}
		if (stateOverride !== undefined) await applyStateOverride(client, stateOverride)
		/** @type {import('./SimulateOutcome.js').SimulateOutcome[]} */
		const outcomes = []
		for (const call of calls) outcomes.push(await executeCall(client, call, traceState, accounts))
		return outcomes
	})
}
