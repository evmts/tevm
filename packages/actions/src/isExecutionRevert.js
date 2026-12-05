/**
 * Identify RPC errors reporting an EVM revert.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isExecutionRevert(error) {
	const { code, message } = /** @type {{code?: unknown; message?: unknown}} */ (error ?? {})
	return code === 3 || ((code === -32000 || code === -32015) && /^execution reverted\b/i.test(String(message)))
}
