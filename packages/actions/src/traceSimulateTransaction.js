/**
 * Read the mined transaction's output and optional traces before snapshot restoration.
 * ZEVM omits output from an empty call frame. An unavailable frame is distinct from empty bytes.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Hex} hash
 * @param {boolean} includeTraces
 * @returns {Promise<{stateDiff:import('@tevm/node').JsonValue;callTrace:import('@tevm/node').JsonValue;returnData:import('viem').Hex|null;failure:string | undefined}>}
 */
export async function traceSimulateTransaction(client, hash, includeTraces) {
	/** @param {Record<string, import('@tevm/node').JsonValue>} config */
	const trace = async (config) => {
		try {
			const result = await client.request({ method: 'debug_traceTransaction', params: [hash, config] })
			return result !== null && typeof result === 'object' && !Array.isArray(result) && !('structLogs' in result)
				? result
				: null
		} catch {
			return null
		}
	}
	const stateDiff = includeTraces ? await trace({ tracer: 'prestateTracer', tracerConfig: { diffMode: true } }) : null
	const frame = await trace({ tracer: 'callTracer', ...(!includeTraces && { tracerConfig: { onlyTopCall: true } }) })
	const output = frame?.['output'] ?? (typeof frame?.['type'] === 'string' ? '0x' : null)
	const failure = frame?.['error']
	return {
		stateDiff,
		callTrace: includeTraces ? frame : null,
		returnData:
			typeof output === 'string' && /^0x(?:[\da-fA-F]{2})*$/.test(output)
				? /** @type {import('viem').Hex} */ (output)
				: null,
		failure: typeof failure === 'string' ? failure : undefined,
	}
}
