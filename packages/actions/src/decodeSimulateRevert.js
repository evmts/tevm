import { decodeErrorResult } from 'viem'

const ERROR_SELECTOR = '0x08c379a0'
const PANIC_SELECTOR = '0x4e487b71'

/**
 * Decode revert data as `Error(string)`, `Panic(uint256)` or a custom error from `abi`.
 * Unknown selectors and empty data keep only the message and raw data.
 * @param {string} message Backend error message.
 * @param {import('viem').Hex} data Raw revert data.
 * @param {import('viem').Abi} [abi] ABI holding custom errors.
 * @returns {import('./SimulateResult.js').SimulateRevert}
 */
export function decodeSimulateRevert(message, data, abi) {
	if (typeof data !== 'string' || data.length < 10) return { message, data: typeof data === 'string' ? data : '0x' }
	try {
		const { errorName, args } = decodeErrorResult({ abi: abi ?? [], data })
		const selector = data.slice(0, 10).toLowerCase()
		const decoded = { message, data, errorName, args: args ?? [] }
		if (errorName === 'Error' && selector === ERROR_SELECTOR && typeof args?.[0] === 'string')
			return { ...decoded, reason: args[0] }
		if (errorName === 'Panic' && selector === PANIC_SELECTOR && typeof args?.[0] === 'bigint')
			return { ...decoded, panicCode: args[0] }
		return decoded
	} catch {
		return { message, data }
	}
}
