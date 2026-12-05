import { toRpcTransaction } from './toRpcTransaction.js'

/**
 * Trace one call, returning null for each unavailable tracer.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./SimulateOutcome.js').PreparedCall} call
 * @param {string} blockTag
 * @param {Record<string, import('@tevm/node').JsonValue>} [stateOverride]
 * @returns {Promise<{stateDiff: import('@tevm/node').JsonValue; callTrace: import('@tevm/node').JsonValue}>}
 */
export async function traceSimulateCall(client, call, blockTag, stateOverride) {
	const transaction = toRpcTransaction(call)
	/** @param {Record<string, import('@tevm/node').JsonValue>} config */
	const trace = async (config) => {
		try {
			const result = await client.request({
				method: 'debug_traceCall',
				params: [transaction, blockTag, { ...config, ...(stateOverride && { stateOverrides: stateOverride }) }],
			})
			return result !== null && typeof result === 'object' && 'structLogs' in result ? null : result
		} catch {
			return null
		}
	}
	const stateDiff = await trace({ tracer: 'prestateTracer', tracerConfig: { diffMode: true } })
	const callTrace = await trace({ tracer: 'callTracer' })
	return { stateDiff, callTrace }
}
