import {
	AbiDecodingDataSizeInvalidError,
	AbiDecodingDataSizeTooSmallError,
	AbiDecodingSizeLimitExceededError,
	AbiDecodingZeroDataError,
	BaseError,
	decodeFunctionResult,
	encodeFunctionData,
	IntegerOutOfRangeError,
	InvalidBytesBooleanError,
	toHex,
} from 'viem'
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
 * Decode an outcome with the call's ABI.
 * @param {import('./SimulateParams.js').SimulateCall} call
 * @param {import('./SimulateOutcome.js').SimulateOutcome} outcome
 * @returns {import('./SimulateResult.js').SimulateCallResult}
 */
function toCallResult({ abi, functionName, args }, { error, ...outcome }) {
	if (error !== undefined) return { ...outcome, error: decodeSimulateRevert(error.message, error.data, abi) }
	if (abi === undefined || functionName === undefined) return outcome
	const parameters = { abi, functionName, args, data: outcome.returnData }
	try {
		return {
			...outcome,
			result: decodeFunctionResult(/** @type {import('viem').DecodeFunctionResultParameters} */ (parameters)),
		}
	} catch (cause) {
		// Only recover from invalid output bytes. Caller errors such as a missing function still throw.
		if (
			cause instanceof AbiDecodingZeroDataError ||
			cause instanceof AbiDecodingDataSizeTooSmallError ||
			cause instanceof AbiDecodingDataSizeInvalidError ||
			cause instanceof AbiDecodingSizeLimitExceededError ||
			cause instanceof InvalidBytesBooleanError ||
			cause instanceof IntegerOutOfRangeError ||
			// viem does not publicly export the cursor's bounds error.
			(cause instanceof BaseError && cause.name === 'PositionOutOfBoundsError')
		)
			return outcome
		throw cause
	}
}

/**
 * Select a simulation backend.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateOutcome.js').PreparedCall[]} calls
 * @param {import('./SimulateParams.js').SimulateParams} params
 * @param {string} executionId
 * @returns {Promise<{outcomes: import('./SimulateOutcome.js').SimulateOutcome[], traceTransfers: boolean}>}
 */
async function execute(client, calls, { blockTag: block = 'latest', stateOverride, trace = true }, executionId) {
	const blockTag = /^0x[\da-fA-F]{1,63}$/.test(block) ? toHex(BigInt(block)) : block
	const overrides = stateOverride === undefined ? undefined : normalizeStateOverride(stateOverride)
	const inspect = trace === true && calls.length === 1
	const outcomes = await simulateWithSimulateV1(client, calls, blockTag, overrides, inspect ? executionId : undefined)
	if (outcomes === undefined) {
		if (blockTag !== 'latest') throw new Error(`Simulating at block ${blockTag} requires eth_simulateV1`)
		return { outcomes: await simulateWithSnapshot(client, calls, overrides, trace === 'replay'), traceTransfers: false }
	}
	const [call] = calls
	const [outcome] = outcomes
	if (trace === 'replay' && call && outcome && calls.length === 1) {
		const replay = await traceSimulateCall(client, call, blockTag, overrides)
		outcome.inspection = { source: 'replay', executionId: null, ...replay }
	}
	return { outcomes, traceTransfers: true }
}

/**
 * Simulate ordered calls and report results, reverts, and transfers.
 * Successful calls preserve their raw return data even when the ABI cannot decode it.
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
	const executionId = toHex(globalThis.crypto.getRandomValues(new Uint8Array(16)))
	const { outcomes, traceTransfers } = await execute(client, prepared, params, executionId)
	/** @type {import('./SimulateResult.js').AssetChange[]} */
	const assetChanges = []
	const calls = outcomes.map((outcome, index) => {
		const call = prepared[index]
		if (!call) throw new Error('Unexpected simulation result')
		const { logs, changes } = extractAssetChanges(call, outcome, traceTransfers)
		for (const change of changes) assetChanges.push(change)
		const result = toCallResult(params.calls[index] ?? {}, { ...outcome, logs })
		return logs.length === outcome.logs.length ? result : { ...result, rawLogs: outcome.logs }
	})
	const stateDiff = calls.map((call) => call.stateDiff)
	const callTrace = calls.map((call) => call.callTrace)
	return {
		executionId,
		success: calls.every((call) => call.success),
		calls,
		assetChanges,
		stateDiff: stateDiff.some((trace) => trace !== null) ? stateDiff : null,
		callTrace: callTrace.some((trace) => trace !== null) ? callTrace : null,
		totalGasUsed: calls.reduce((total, call) => total + call.gasUsed, 0n),
	}
}
