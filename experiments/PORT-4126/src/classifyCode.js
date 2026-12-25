// BLOCKHASH, COINBASE, TIMESTAMP, NUMBER, PREVRANDAO, GASLIMIT, BASEFEE, BLOBHASH, BLOBBASEFEE
const BLOCK_OPCODES = new Set([0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x48, 0x49, 0x4a])
// CREATE, CREATE2
const CREATE_OPCODES = new Set([0xf0, 0xf5])

/**
 * Drop the CBOR metadata Solidity appends after an INVALID opcode. Its hash bytes would read as random opcodes.
 * @param {string} code
 */
function withoutMetadata(code) {
	const length = Number.parseInt(code.slice(-4), 16) * 2
	const start = code.length - 4 - length
	return start > 2 && /^a[1-4]6[45](69706673|627a7a72|736f6c63)/.test(code.slice(start, start + 14))
		? code.slice(0, start)
		: code
}

/** @param {string} code @param {Set<number>} opcodes */
function contains(code, opcodes) {
	for (let i = 2; i < code.length; i += 2) {
		const op = Number.parseInt(code.slice(i, i + 2), 16)
		if (opcodes.has(op)) return true
		if (op >= 0x60 && op <= 0x7f) i += (op - 0x5f) * 2
	}
	return false
}

/**
 * Decide what can change in an account without any tracked value changing. Unreachable bytes that look like an
 * opcode count, which costs a recomputation and never a stale value.
 * @param {string} code Hex runtime bytecode.
 */
export function classifyCode(code) {
	const executable = withoutMetadata(code)
	return {
		/** Results may change with the block alone. */
		observesBlock: contains(executable, BLOCK_OPCODES),
		/** Code and nonce cannot change while the chain only extends. Factories bump nonces; EIP-7702 swaps code. */
		fixed: !code.startsWith('0xef0100') && !contains(executable, CREATE_OPCODES),
	}
}
