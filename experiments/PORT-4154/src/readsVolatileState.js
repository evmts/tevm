/**
 * Opcodes whose result can change without a change to a tracked storage slot or tracked code.
 * EXTCODESIZE and EXTCODECOPY are absent because `createLiveReads` tracks the code of every accessed account.
 * GAS is absent because each execution gets a fixed gas limit.
 * @type {ReadonlyMap<number, string>}
 */
export const VOLATILE_OPCODES = new Map([
	[0x31, 'BALANCE'],
	[0x3f, 'EXTCODEHASH'],
	[0x40, 'BLOCKHASH'],
	[0x41, 'COINBASE'],
	[0x42, 'TIMESTAMP'],
	[0x43, 'NUMBER'],
	[0x44, 'PREVRANDAO'],
	[0x45, 'GASLIMIT'],
	[0x47, 'SELFBALANCE'],
	[0x48, 'BASEFEE'],
	[0x4a, 'BLOBBASEFEE'],
	[0x4b, 'SLOTNUM'],
])

/** Names a tracer can report for the same opcodes. */
export const VOLATILE_NAMES = new Set([...VOLATILE_OPCODES.values(), 'DIFFICULTY'])

/** STOP, JUMP, RETURN, REVERT, INVALID and SELFDESTRUCT: the next instruction runs only if it is a JUMPDEST. */
const TERMINATORS = new Set([0x00, 0x56, 0xf3, 0xfd, 0xfe, 0xff])
const JUMPDEST = 0x5b

/**
 * Report whether runtime code contains a volatile opcode that some call could reach. The sweep skips PUSH data as the
 * EVM's own JUMPDEST analysis does, and skips bytes between a terminator and the next JUMPDEST, such as Solidity's
 * metadata. It never misses a reachable opcode. It can report one that a given call does not reach.
 * @param {string} code 0x-prefixed runtime code
 */
export const readsVolatileState = (code) => {
	let live = true
	for (let i = 2; i < code.length; i += 2) {
		const op = Number.parseInt(code.slice(i, i + 2), 16)
		if (op >= 0x60 && op <= 0x7f) i += (op - 0x5f) * 2
		else if (op === JUMPDEST) live = true
		else if (live && VOLATILE_OPCODES.has(op)) return true
		else if (TERMINATORS.has(op)) live = false
	}
	return false
}
