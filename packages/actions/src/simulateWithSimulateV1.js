import { hexToBigInt } from 'viem'
import { readExecutionRevert, readRpcErrorCode } from './readExecutionRevert.js'
import { toRpcTransaction } from './toRpcTransaction.js'

const HEX_BYTES_RE = /^0x(?:[\da-fA-F]{2})*$/

/**
 * @typedef {{status: string; returnData?: import('viem').Hex; gasUsed: import('viem').Hex; logs?: import('./SimulateResult.js').SimulateLog[];
 *   error?: {code?: number; message: string; data?: import('viem').Hex}}} SimulatedCall
 */

/** @param {unknown} value @returns {import('viem').Hex | undefined} */
const validHex = (value) =>
	typeof value === 'string' && HEX_BYTES_RE.test(value) ? /** @type {import('viem').Hex} */ (value) : undefined

/**
 * Convert one `eth_simulateV1` call result to an outcome.
 * @param {SimulatedCall} call
 * @returns {import('./SimulateOutcome.js').SimulateOutcome}
 */
function toOutcome(call) {
	const { gasUsed, logs = [], error } = call
	const bytes = validHex(call.returnData)
	const parsedError = error ? readExecutionRevert(error, { includeHalts: true }) : undefined
	if (error?.code !== undefined && parsedError === undefined) throw Object.assign(new Error(error.message), error)
	const success = call.status === '0x1'
	if (success && call.returnData !== undefined && bytes === undefined)
		throw new Error('Invalid eth_simulateV1 return data: expected hex bytes')
	const returnData = bytes ?? '0x'
	const errorData = validHex(error?.data)
	const resolvedData = errorData && errorData !== '0x' ? errorData : returnData
	return {
		success,
		returnData,
		gasUsed: hexToBigInt(gasUsed),
		logs: logs.map(({ address, topics, data }) => ({ address, topics, data })),
		...(!success && { error: { message: error?.message ?? 'execution reverted', data: resolvedData } }),
		stateDiff: null,
		callTrace: null,
	}
}

/**
 * Run a stateless bundle with transfer logs and validation disabled.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {readonly import('./SimulateOutcome.js').PreparedCall[]} calls
 * @param {string} blockTag
 * @param {Record<string, import('@tevm/node').JsonValue>} [stateOverride]
 * @returns {Promise<import('./SimulateOutcome.js').SimulateOutcome[] | undefined>} Undefined for method not found.
 */
export async function simulateWithSimulateV1(client, calls, blockTag, stateOverride) {
	const block = { calls: calls.map(toRpcTransaction), ...(stateOverride ? { stateOverrides: stateOverride } : {}) }
	/** @type {{calls: SimulatedCall[]}[]} */
	let blocks
	try {
		blocks = /** @type {{calls: SimulatedCall[]}[]} */ (
			await client.request({
				method: 'eth_simulateV1',
				params: [{ blockStateCalls: [block], validation: false, traceTransfers: true }, blockTag],
			})
		)
	} catch (error) {
		if (readRpcErrorCode(error) === -32601) return undefined
		throw error
	}
	const results = blocks?.[0]?.calls
	if (!Array.isArray(blocks) || blocks.length !== 1 || !Array.isArray(results) || results.length !== calls.length)
		throw new Error(`Expected one eth_simulateV1 block with ${calls.length} call results`)
	return results.map(toOutcome)
}
