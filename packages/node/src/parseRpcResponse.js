import { NativeRpcError } from './NativeRpcError.js'

/**
 * Decode one JSON-RPC response. A backend that answers with anything other than a JSON-RPC 2.0
 * response to request `expectedId` is a transport fault, so it throws instead of yielding `undefined`.
 * An error response may carry a null id: the backend could not read the request id.
 * @param {string | null} json Raw backend response.
 * @param {number} expectedId ID of the request the response answers.
 * @returns {import('./ZevmEngine.js').JsonValue} The `result` member.
 * @throws {NativeRpcError} When the response is a well-formed JSON-RPC error.
 * @throws {Error} When the response is not a valid JSON-RPC 2.0 response to `expectedId`.
 * @example
 * import { parseRpcResponse } from './parseRpcResponse.js'
 * parseRpcResponse('{"jsonrpc":"2.0","id":1,"result":"0x1"}', 1) // '0x1'
 */
export const parseRpcResponse = (json, expectedId) => {
	if (typeof json !== 'string') throw new Error('backend returned an invalid JSON-RPC response')
	const response = JSON.parse(json)
	if (response === null || typeof response !== 'object' || Array.isArray(response))
		throw new Error('backend returned an invalid JSON-RPC response')
	if (response.jsonrpc !== '2.0')
		throw new Error('backend returned an invalid JSON-RPC response: jsonrpc must be "2.0"')
	const hasResult = Object.hasOwn(response, 'result')
	const hasError = Object.hasOwn(response, 'error')
	if (response.id !== expectedId && !(response.id === null && hasError && !hasResult))
		throw new Error(
			`backend returned a JSON-RPC response with id ${JSON.stringify(response.id)} for request id ${expectedId}`,
		)
	// JSON-RPC 2.0: exactly one of `result` and `error` is present.
	if (hasResult === hasError)
		throw new Error(
			`backend returned an invalid JSON-RPC response: ${hasResult ? 'both `result` and `error` are present' : 'neither `result` nor `error` is present'}`,
		)
	if (!hasError) return response.result
	const error = response.error
	if (
		error === null ||
		typeof error !== 'object' ||
		Array.isArray(error) ||
		!Number.isInteger(error.code) ||
		typeof error.message !== 'string'
	)
		throw new Error(
			'backend returned an invalid JSON-RPC response: error must be an object with an integer `code` and a string `message`',
		)
	throw new NativeRpcError(error)
}
