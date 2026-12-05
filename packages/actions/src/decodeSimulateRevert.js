import { decodeErrorResult } from 'viem'

/**
 * Decode revert data as `Error(string)`, `Panic(uint256)` or a custom error from `abi`.
 * Unknown selectors and empty data keep only the message and raw data.
 * @param {string} message Backend error message.
 * @param {import('viem').Hex} data Raw revert data.
 * @param {import('viem').Abi} [abi] ABI holding custom errors.
 * @returns {import('./SimulateResult.js').SimulateRevert}
 */
export function decodeSimulateRevert(message, data, abi) {
	if (data.length < 10) return { message, data }
	try {
		const { errorName, args } = decodeErrorResult({ abi: abi ?? [], data })
		const decoded = { message, data, errorName, args: args ?? [] }
		if (errorName === 'Error') return { ...decoded, reason: String(args?.[0]) }
		if (errorName === 'Panic') return { ...decoded, panicCode: BigInt(String(args?.[0])) }
		return decoded
	} catch {
		return { message, data }
	}
}
