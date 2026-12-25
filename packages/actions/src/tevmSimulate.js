import { decodeFunctionResult, encodeFunctionData, toHex } from 'viem'
import { decodeSimulateRevert } from './decodeSimulateRevert.js'
import { extractAssetChanges } from './extractAssetChanges.js'
import { normalizeStateOverride } from './normalizeStateOverride.js'
import { simulateWithSimulateV1 } from './simulateWithSimulateV1.js'
import { simulateWithSnapshot } from './simulateWithSnapshot.js'
import { traceSimulateCall } from './traceSimulateCall.js'

/**
 * Encode calldata and resolve the sender.
 * @param {import('./SimulateParams.js').SimulateCall} call
 * @param {import('viem').Address | undefined} defaultFrom
 * @returns {import('./SimulateOutcome.js').PreparedCall}
 */
function prepareCall({ to, from, data, value, gas, abi, functionName, args }, defaultFrom) {
	const sender = from ?? defaultFrom
	if (sender === undefined) throw new Error('No accounts available. Supply a from address for each call.')
	if (data === undefined) {
		if ((abi !== undefined) !== (functionName !== undefined))
			throw new TypeError('Both abi and functionName are required when encoding calldata')
		if (args !== undefined && (abi === undefined || functionName === undefined))
			throw new TypeError('args requires both abi and functionName')
	}
	const encoded =
		abi !== undefined && functionName !== undefined && data === undefined
			? encodeFunctionData(/** @type {import('viem').EncodeFunctionDataParameters} */ ({ abi, functionName, args }))
			: data
	if (encoded !== undefined && !/^0x(?:[\da-fA-F]{2})*$/.test(encoded))
		throw new TypeError('Expected byte data for calldata')
	return {
		from: sender,
		...(to === undefined ? {} : { to }),
		...(encoded === undefined ? {} : { data: encoded }),
		...(value === undefined ? {} : { value }),
		...(gas === undefined ? {} : { gas }),
	}
}

/**
 * Decode an outcome with the call's ABI. A successful call can return no data even when its ABI declares
 * outputs (a token whose `transfer` returns nothing, or an address without code), so it has no `result`.
 * @param {import('./SimulateParams.js').SimulateCall} call
 * @param {import('./SimulateOutcome.js').SimulateOutcome} outcome
 * @returns {import('./SimulateResult.js').SimulateCallResult}
 */
function toCallResult({ abi, functionName, args }, { error, ...outcome }) {
	if (error !== undefined) return { ...outcome, error: decodeSimulateRevert(error.message, error.data, abi) }
	if (abi === undefined || functionName === undefined || outcome.returnData === '0x') return outcome
	const parameters = { abi, functionName, args, data: outcome.returnData }
	return {
		...outcome,
		result: decodeFunctionResult(/** @type {import('viem').DecodeFunctionResultParameters} */ (parameters)),
	}
}

/**
 * Select a simulation backend.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateOutcome.js').PreparedCall[]} calls
 * @param {import('./SimulateParams.js').SimulateParams} params
 * @returns {Promise<import('./SimulateOutcome.js').SimulateOutcome[]>}
 */
async function execute(client, calls, { blockTag: block = 'latest', stateOverride, trace = true }) {
	const blockTag = /^0x[\da-fA-F]{1,63}$/.test(block) ? toHex(BigInt(block)) : block
	const overrides = stateOverride === undefined ? undefined : normalizeStateOverride(stateOverride)
	const outcomes = await simulateWithSimulateV1(client, calls, blockTag, overrides)
	if (outcomes === undefined) {
		if (blockTag !== 'latest') throw new Error(`Simulating at block ${blockTag} requires eth_simulateV1`)
		return simulateWithSnapshot(client, calls, overrides, trace)
	}
	const [call] = calls
	const [outcome] = outcomes
	if (!trace || !call || !outcome || calls.length !== 1) return outcomes
	return [{ ...outcome, ...(await traceSimulateCall(client, call, blockTag, overrides)) }]
}

/**
 * Simulate ordered calls and report results, reverts, and transfers.
 * V1 supports single-call traces. Snapshot fallback requires exclusive node access.
 *
 * @example
 * import { tevmSimulate } from '@tevm/actions'
 * import { createZevmEngine } from '@tevm/node'
 *
 * const client = createZevmEngine()
 * try {
 *   const result = await tevmSimulate(client, {
 *     calls: [{ to: '0x0000000000000000000000000000000000000123', value: 1n }],
 *   })
 *   if (!result.success) throw new Error('Simulation failed')
 * } finally {
 *   await client.close()
 * }
 *
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateParams.js').SimulateParams} params
 * @returns {Promise<import('./SimulateResult.js').SimulateResult>}
 * @throws {Error} If execution or cleanup fails, or the block is unsupported.
 */
export async function tevmSimulate(client, params) {
	const needsDefault = params.calls.some((call) => call.from === undefined)
	const accounts = needsDefault
		? /** @type {import('viem').Address[]} */ (await client.request({ method: 'eth_accounts' }))
		: []
	const prepared = params.calls.map((call) => prepareCall(call, accounts[0]))
	const outcomes = await execute(client, prepared, params)
	const calls = outcomes.map((outcome, index) => toCallResult(params.calls[index] ?? {}, outcome))
	const stateDiff = calls.map((call) => call.stateDiff)
	const callTrace = calls.map((call) => call.callTrace)
	return {
		success: calls.every((call) => call.success),
		calls,
		assetChanges: prepared.flatMap((call, index) => {
			const outcome = outcomes[index]
			return outcome ? extractAssetChanges(call, outcome) : []
		}),
		stateDiff: stateDiff.some((trace) => trace !== null) ? stateDiff : null,
		callTrace: callTrace.some((trace) => trace !== null) ? callTrace : null,
		totalGasUsed: calls.reduce((total, call) => total + call.gasUsed, 0n),
	}
}
