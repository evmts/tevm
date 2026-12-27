import { readExecutionRevert } from './readExecutionRevert.js'

/**
 * Identify RPC errors reporting an EVM revert, including viem-wrapped error chains.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isExecutionRevert(error) {
	return readExecutionRevert(error) !== undefined
}
