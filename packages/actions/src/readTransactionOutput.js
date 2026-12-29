/**
 * Read the bytes a mined transaction returned. A receipt omits them, and repeating the call would run against
 * later state, so replay the transaction itself.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Hex} txHash
 * @returns {Promise<import('viem').Hex | undefined>} `undefined` when the backend cannot trace the transaction. The
 * transaction is already committed, so a failed trace is never thrown.
 * @internal
 */
export async function readTransactionOutput(client, txHash) {
	try {
		const trace = await client.request({
			method: 'debug_traceTransaction',
			params: [txHash, { tracer: 'callTracer', tracerConfig: { onlyTopCall: true } }],
		})
		if (trace === null || typeof trace !== 'object' || Array.isArray(trace)) return undefined
		const output = trace['output']
		return typeof output === 'string' && /^0x(?:[\da-f]{2})*$/i.test(output)
			? /** @type {import('viem').Hex} */ (output)
			: undefined
	} catch {
		return undefined
	}
}
