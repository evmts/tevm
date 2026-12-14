import { isExecutionRevert } from './isExecutionRevert.js'

/**
 * Unwrap viem's RPC errors without matching provider text in a transport error or request body.
 * The HTTP path uses at most two wrappers, InvalidInputRpcError and RpcRequestError.
 * @param {unknown} error
 * @returns {{message: string; data: import('viem').Hex} | undefined}
 */
export function readExecutionRevert(error) {
	/** @typedef {{code?: unknown; name?: unknown; cause?: unknown; details?: unknown; message?: unknown; data?: unknown}} RpcFailure */
	let failure = /** @type {RpcFailure | null} */ (error)
	if (!failure) return undefined
	let data = failure.data
	let message = failure.message
	for (let depth = 0; depth < 2; depth++) {
		if (failure.name !== 'InvalidInputRpcError' && failure.name !== 'RpcRequestError') break
		if (typeof failure.details === 'string') message = failure.details
		const cause = /** @type {RpcFailure | undefined} */ (failure.cause)
		if (!cause || cause.code !== failure.code) break
		failure = cause
		message = failure.message ?? message
		data = failure.data ?? data
	}
	if (!isExecutionRevert({ code: failure.code, message })) return undefined
	return {
		message: typeof message === 'string' ? message : 'execution reverted',
		data:
			typeof data === 'string' && /^0x(?:[\da-fA-F]{2})*$/.test(data) ? /** @type {import('viem').Hex} */ (data) : '0x',
	}
}
