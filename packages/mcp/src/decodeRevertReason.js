import { decodeErrorResult } from 'viem'

/**
 * Decodes `Error(string)`, `Panic(uint256)`, or an ABI-declared custom error from revert data.
 *
 * @param {unknown} returnValue - Raw return data from a failed call.
 * @param {ReadonlyArray<unknown>} [abi] - Optional ABI carrying custom errors.
 * @returns {string | undefined} A human-readable reason, or undefined when the payload is not decodable.
 *
 * @example
 * ```js
 * import { decodeRevertReason } from './decodeRevertReason.js'
 *
 * decodeRevertReason('0x08c379a0...') // 'Error: reason'
 * ```
 */
export const decodeRevertReason = (returnValue, abi = []) => {
	if (typeof returnValue !== 'string' || returnValue.length < 10) return undefined
	try {
		const decoded = decodeErrorResult({
			abi: /** @type {import('viem').Abi} */ (abi),
			data: /** @type {`0x${string}`} */ (returnValue),
		})
		const args = (decoded.args ?? []).map((value) => String(value))
		return args.length > 0 ? `${decoded.errorName}: ${args.join(', ')}` : decoded.errorName
	} catch {
		return undefined
	}
}
