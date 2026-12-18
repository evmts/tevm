import { readRpcErrorCode } from './readExecutionRevert.js'
import { toRpcTransaction } from './toRpcTransaction.js'

/**
 * Trace one call concurrently with `prestateTracer` and `callTracer`, returning `null` for each
 * unavailable tracer and disabling further probes on `-32601` Method not found.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateOutcome.js').PreparedCall} call
 * @param {string} blockTag
 * @param {Record<string, import('@tevm/node').JsonValue>} [stateOverride]
 * @param {{ enabled: boolean }} [traceState]
 * @returns {Promise<{stateDiff: import('@tevm/node').JsonValue; callTrace: import('@tevm/node').JsonValue}>}
 */
export async function traceSimulateCall(client, call, blockTag, stateOverride, traceState) {
	const transaction = toRpcTransaction(call)
	/** @param {Record<string, import('@tevm/node').JsonValue>} config */
	const trace = async (config) => {
		try {
			const result = await client.request({
				method: 'debug_traceCall',
				params: [transaction, blockTag, { ...config, ...(stateOverride && { stateOverrides: stateOverride }) }],
			})
			return result !== null && typeof result === 'object' && 'structLogs' in result ? null : result
		} catch (error) {
			if (traceState && readRpcErrorCode(error) === -32601) traceState.enabled = false
			return null
		}
	}
	const [stateDiff, callTrace] = await Promise.all([
		trace({ tracer: 'prestateTracer', tracerConfig: { diffMode: true } }),
		trace({ tracer: 'callTracer' }),
	])
	return { stateDiff, callTrace }
}
