import { toHex } from 'viem'

/**
 * Convert a prepared simulation call to the JSON-RPC transaction object shape.
 * @param {import('./SimulateOutcome.js').PreparedCall} call
 * @returns {Record<string, import('@tevm/node').JsonValue>}
 */
export function toRpcTransaction(call) {
	/** @type {Record<string, import('@tevm/node').JsonValue>} */
	const transaction = { from: call.from }
	if (call.to !== undefined) transaction['to'] = call.to
	if (call.data !== undefined) transaction['data'] = call.data
	if (call.value !== undefined) transaction['value'] = toHex(call.value)
	if (call.gas !== undefined) transaction['gas'] = toHex(call.gas)
	return transaction
}
