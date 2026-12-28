const HEX_BYTES_RE = /^0x(?:[\da-fA-F]{2})*$/
const REVERT_MSG_RE = /^execution reverted\b/i
const VM_ERROR_RE = /^vm execution error(?::|$)/i
const HALT_MSG_RE =
	/^(?:out of gas|invalid opcode|invalid jump|stack underflow|stack overflow|stack limit reached|write protection|state change during static call|max code size exceeded|return data out of bounds|contract creation code storage out of gas)\b/i

/**
 * Walk an error's `cause` chain (with cycle protection) and yield each object node.
 * @param {unknown} error
 * @returns {Array<Record<string, unknown>>}
 */
export function walkErrorChain(error) {
	/** @type {Array<Record<string, unknown>>} */
	const chain = []
	const seen = new Set()
	/** @type {unknown} */
	let current = error
	while (current !== null && typeof current === 'object' && !seen.has(current) && chain.length < 12) {
		seen.add(current)
		chain.push(/** @type {Record<string, unknown>} */ (current))
		current = /** @type {{ cause?: unknown }} */ (current).cause
	}
	return chain
}

/**
 * Extract the underlying numeric JSON-RPC error code from an error or its viem `cause` chain.
 * @param {unknown} error
 * @returns {number | undefined}
 */
export function readRpcErrorCode(error) {
	for (const node of walkErrorChain(error)) {
		const code = node['code']
		if (typeof code === 'number' && Number.isInteger(code) && code !== -1) return code
	}
	const top = /** @type {{ code?: unknown } | null} */ (error)
	return typeof top?.code === 'number' && Number.isInteger(top.code) ? top.code : undefined
}

/** @param {Record<string, unknown>} node */
const nodeMessages = (node) =>
	[node['shortMessage'], node['details'], node['message']].filter((value) => typeof value === 'string')

/** @param {unknown} value @returns {import('viem').Hex | undefined} */
const validHexBytes = (value) =>
	typeof value === 'string' && HEX_BYTES_RE.test(value) ? /** @type {import('viem').Hex} */ (value) : undefined

/**
 * Extract revert or EVM halt details from a direct RPC error or a viem-wrapped error chain
 * (`UnknownRpcError`, `InvalidInputRpcError`, `RpcRequestError`).
 * @param {unknown} error
 * @param {{ includeHalts?: boolean }} [options]
 * @returns {{ message: string; data: import('viem').Hex; isHalt: boolean } | undefined}
 */
export function readExecutionRevert(error, { includeHalts = false } = {}) {
	const chain = walkErrorChain(error)
	/** @type {import('viem').Hex | undefined} */
	let bestData
	for (const node of chain) {
		const candidate = validHexBytes(node['data'])
		if (candidate !== undefined && (bestData === undefined || (bestData === '0x' && candidate.length > 2))) {
			bestData = candidate
		}
	}
	for (const node of chain) {
		const code = node['code']
		const messages = nodeMessages(node)
		const revertMessage = messages.find((msg) => REVERT_MSG_RE.test(msg))
		const haltMessage = includeHalts
			? messages.find((msg) => HALT_MSG_RE.test(msg) || (code === -32015 && VM_ERROR_RE.test(msg)))
			: undefined
		if (code === 3 || ((code === -32000 || code === -32015) && revertMessage !== undefined)) {
			const message = revertMessage ?? messages[0] ?? 'execution reverted'
			return { message, data: bestData ?? '0x', isHalt: false }
		}
		if (includeHalts && (code === -32015 || code === -32000) && haltMessage !== undefined) {
			return { message: haltMessage, data: bestData ?? '0x', isHalt: true }
		}
	}
	return undefined
}
