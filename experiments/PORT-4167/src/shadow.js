/**
 * Provenance shadow of a struct-log trace.
 *
 * The engine already did the arithmetic: every concrete value is read back from the trace. This pass only
 * records where each word came from, so a branch condition can be followed through memory, calldata, return
 * data, storage and call frames to the transaction inputs and state that produced it.
 *
 * @typedef {{kind: string, address?: string, slot?: string, offset?: number, slotNode?: Node}} Leaf
 * @typedef {{op: string, args: Node[], v?: string, n?: bigint, leaf?: Leaf, bytes?: ([Node, number] | undefined)[]}} Node
 * @typedef {{address: string, code: string, input: Region, root: boolean, parent?: Frame, step: number, value: Node, caller: Node}} FrameInfo
 * @typedef {FrameInfo & {stack: Node[], mem: Region, ret: Region, journal: [string, Node | undefined][], pending?: any}} Frame
 * @typedef {{step: number, pc: number, frame: Frame, cond: Node, truth: boolean}} Guard
 */

const WORD = 32
const ZERO = '0'.repeat(64)
/** Pop counts for operations whose result depends only on their operands. */
const PURE = {
	ADD: 2,
	MUL: 2,
	SUB: 2,
	DIV: 2,
	SDIV: 2,
	MOD: 2,
	SMOD: 2,
	ADDMOD: 3,
	MULMOD: 3,
	EXP: 2,
	SIGNEXTEND: 2,
	LT: 2,
	GT: 2,
	SLT: 2,
	SGT: 2,
	EQ: 2,
	ISZERO: 1,
	AND: 2,
	OR: 2,
	XOR: 2,
	NOT: 1,
	BYTE: 2,
	SHL: 2,
	SHR: 2,
	SAR: 2,
	CLZ: 1,
}
/** Zero-pop operations. `true` marks inputs an intervention can change. */
const SOURCE = {
	ADDRESS: 0,
	ORIGIN: 1,
	CALLDATASIZE: 0,
	CODESIZE: 0,
	GASPRICE: 0,
	RETURNDATASIZE: 0,
	COINBASE: 0,
	TIMESTAMP: 1,
	NUMBER: 1,
	PREVRANDAO: 0,
	DIFFICULTY: 0,
	GASLIMIT: 0,
	CHAINID: 0,
	SELFBALANCE: 1,
	BASEFEE: 0,
	BLOBBASEFEE: 0,
	PC: 0,
	MSIZE: 0,
	GAS: 0,
	PUSH0: 0,
}
const COPY = { CALLDATACOPY: 'input', RETURNDATACOPY: 'ret', CODECOPY: null }

/** @param {string} op @param {Node[]} [args] @param {string} [v] @param {Leaf} [leaf] @returns {Node} */
const mk = (op, args = [], v, leaf) => ({ op, args, v, leaf })
const zero = mk('CONST', [], ZERO)

/** @param {Node} node */
export const val = (node) => (node.n ??= BigInt(`0x${node.v ?? '0'}`))
/** @param {string} word */
const toAddress = (word) => `0x${word.slice(-40)}`

/** Byte-addressed map from offsets to the word node and byte index stored there. */
class Region {
	/** @type {Map<number, [Node, number]>} */
	bytes = new Map()
	/** @param {number} at @param {Node} node */
	word(at, node) {
		for (let i = 0; i < WORD; i++) {
			const byte = node.bytes ? node.bytes[i] : [node, i]
			byte ? this.bytes.set(at + i, byte) : this.bytes.delete(at + i)
		}
	}
	/** Copies `[from, from + size)` of `source`; bytes it does not know become zero. */
	copy(at, source, from, size) {
		const picked = []
		for (let i = 0; i < size; i++) picked.push(source.bytes.get(from + i))
		for (const [i, byte] of picked.entries()) byte ? this.bytes.set(at + i, byte) : this.bytes.delete(at + i)
	}
	/** Node for the word at `at`: the stored node when it is intact, otherwise a CONCAT that remembers its bytes. */
	read(at) {
		const first = this.bytes.get(at)
		let whole = first?.[1] === 0
		const parts = new Set()
		const bytes = []
		let hex = ''
		let known = true
		for (let i = 0; i < WORD; i++) {
			const byte = this.bytes.get(at + i)
			bytes.push(byte)
			if (byte) parts.add(byte[0])
			if (!byte || byte[0] !== first?.[0] || byte[1] !== i) whole = false
			if (byte && byte[0].v === undefined) known = false
			hex += byte?.[0].v ? byte[0].v.slice(byte[1] * 2, byte[1] * 2 + 2) : '00'
		}
		if (whole && first) return first[0]
		return parts.size === 0 ? zero : { ...mk('CONCAT', [...parts], known ? hex : undefined), bytes }
	}
}

/** @param {string} data Root calldata. Bytes 0-3 select the function and are never offered as an input. */
const rootInput = (data) => {
	const region = new Region()
	const hex = data.slice(2)
	const selector = mk('CONST', [], hex.slice(0, 8).padEnd(64, '0'))
	for (let i = 0; i < 4; i++) region.bytes.set(i, [selector, i])
	for (let at = 4; at < hex.length / 2; at += WORD) {
		const v = hex.slice(at * 2, (at + WORD) * 2).padEnd(64, '0')
		region.word(at, mk('CALLDATA', [], v, { kind: 'calldata', offset: at }))
	}
	return region
}

/**
 * @param {any[]} steps `debug_traceCall` struct logs with stacks.
 * @param {{to: string, from: string, data?: string, value?: string}} call
 * @returns {{guards: Guard[], calls: {step: number, to: string, frame: Frame, entered: boolean, value: bigint}[], halt?: string}}
 */
export function shadow(steps, call) {
	/** @type {Guard[]} */
	const guards = []
	const calls = []
	/** @type {Map<string, Node>} */
	const storage = new Map()
	const word = (hex) => (hex ?? '0x0').slice(2).padStart(64, '0')
	const open = (info) => ({ stack: [], mem: new Region(), ret: new Region(), journal: [], ...info })
	/** @type {any} */
	let frame = open({
		address: call.to.toLowerCase(),
		code: call.to.toLowerCase(),
		root: true,
		step: 0,
		input: rootInput(call.data ?? '0x'),
		caller: mk('CALLER', [], word(call.from), { kind: 'caller' }),
		value: mk('CALLVALUE', [], word(call.value), { kind: 'value' }),
	})
	const origin = frame.caller
	let halt

	for (let i = 0; i < steps.length; i++) {
		const { op, pc, depth, stack, error } = steps[i]
		const next = steps[i + 1]
		const nodes = frame.stack
		const pop = () => nodes.pop() ?? zero
		const num = (node) => Number(val(node))
		// The next step of this frame shows the result on top of the stack.
		const push = (node) => {
			if (node.v === undefined && next?.depth === depth) node.v = next.stack.at(-1)
			nodes.push(node)
		}
		// The trace stack is authoritative: values the shadow could not know are filled in from it.
		const top = nodes.at(-1)
		if (top && top.v === undefined) top.v = stack.at(-1)
		if (error) halt = error

		if (op.startsWith('PUSH') && op !== 'PUSH0') push(mk('CONST'))
		else if (op.startsWith('DUP')) nodes.push(nodes.at(-Number(op.slice(3))) ?? zero)
		else if (op.startsWith('SWAP')) {
			const j = nodes.length - 1 - Number(op.slice(4))
			const last = nodes.length - 1
			;[nodes[j], nodes[last]] = [nodes[last], nodes[j]]
		} else if (op in PURE) {
			const args = []
			for (let k = 0; k < PURE[op]; k++) args.push(pop())
			push(args.some((a) => a.bytes) ? (splice(op, args) ?? mk(op, args)) : mk(op, args))
		} else if (op in SOURCE) {
			const kind = op === 'SELFBALANCE' ? 'balance' : op.toLowerCase()
			if (op === 'ORIGIN') push(origin)
			else push(mk(op, [], undefined, SOURCE[op] ? { kind, address: frame.address } : undefined))
		} else if (op === 'CALLER') push(frame.caller)
		else if (op === 'CALLVALUE') push(frame.value)
		else if (op === 'BALANCE') {
			const who = pop()
			push(mk(op, [who], undefined, { kind: 'balance', address: toAddress(who.v ?? ZERO) }))
		} else if (op === 'EXTCODESIZE') {
			const who = pop()
			push(mk(op, [who], undefined, { kind: 'codesize', address: toAddress(who.v ?? ZERO) }))
		} else if (op === 'EXTCODEHASH' || op === 'BLOCKHASH' || op === 'BLOBHASH') push(mk(op, [pop()]))
		else if (op === 'POP') pop()
		else if (op === 'JUMP') pop()
		else if (op === 'JUMPI') {
			pop()
			const cond = pop()
			guards.push({ step: i, pc, frame, cond, truth: val(cond) !== 0n })
		} else if (op === 'MLOAD') push(frame.mem.read(num(pop())))
		else if (op === 'MSTORE') {
			const at = num(pop())
			frame.mem.word(at, pop())
		} else if (op === 'MSTORE8') {
			const at = num(pop())
			frame.mem.bytes.set(at, [pop(), 31])
		} else if (op === 'MCOPY' || op in COPY) {
			const [at, from, size] = [num(pop()), num(pop()), num(pop())]
			if (op === 'CODECOPY') opaque(frame.mem, at, size, mk('CODE'))
			else frame.mem.copy(at, op === 'MCOPY' ? frame.mem : frame[COPY[op]], from, size)
		} else if (op === 'EXTCODECOPY') {
			pop()
			const at = num(pop())
			pop()
			opaque(frame.mem, at, num(pop()), mk('CODE'))
		} else if (op === 'CALLDATALOAD') {
			const at = val(pop())
			push(at > 1n << 32n ? zero : frame.input.read(Number(at)))
		} else if (op === 'KECCAK256' || op === 'SHA3') {
			const [at, size] = [num(pop()), num(pop())]
			const words = []
			for (let k = 0; k < size && words.length < 4; k += WORD) words.push(frame.mem.read(at + k))
			push(mk('KECCAK256', words))
		} else if (op === 'SLOAD' || op === 'TLOAD') {
			const slotNode = pop()
			const slot = `0x${slotNode.v ?? ZERO}`
			const key = `${op[0]}${frame.address}${slot}`
			const known = storage.get(key)
			if (!known) {
				const leaf = op === 'SLOAD' ? { kind: 'storage', address: frame.address, slot, slotNode } : undefined
				storage.set(key, mk(op, [], undefined, leaf))
			}
			push(/** @type {Node} */ (storage.get(key)))
		} else if (op === 'SSTORE' || op === 'TSTORE') {
			const key = `${op[0]}${frame.address}0x${pop().v ?? ZERO}`
			frame.journal.push([key, storage.get(key)])
			storage.set(key, pop())
		} else if (op.startsWith('LOG')) for (let k = 0; k < Number(op.slice(3)) + 2; k++) pop()
		else if (op === 'CALL' || op === 'CALLCODE' || op === 'DELEGATECALL' || op === 'STATICCALL') {
			pop()
			const to = toAddress(pop().v ?? ZERO)
			const sent = op === 'CALL' || op === 'CALLCODE' ? pop() : undefined
			const [at, size, outAt, outSize] = [num(pop()), num(pop()), num(pop()), num(pop())]
			const entered = next !== undefined && next.depth > depth
			calls.push({ step: i, to, frame, entered, value: sent ? val(sent) : 0n })
			const result = mk('CALLRESULT')
			if (entered) {
				const input = new Region()
				input.copy(0, frame.mem, at, size)
				const inherits = op === 'DELEGATECALL' || op === 'CALLCODE'
				frame.pending = { result, outAt, outSize }
				frame = open({
					address: inherits ? frame.address : to,
					code: to,
					root: false,
					parent: frame,
					step: i + 1,
					input,
					caller: op === 'DELEGATECALL' ? frame.caller : mk('ADDRESS', [], frame.address.slice(2).padStart(64, '0')),
					value: op === 'DELEGATECALL' ? frame.value : (sent ?? zero),
				})
				continue
			}
			// Precompile, account without code, or a transfer the sender could not fund.
			frame.ret = new Region()
			opaque(frame.ret, 0, Math.min(outSize, 4096), mk('PRECOMPILE'))
			if (outSize) frame.mem.copy(outAt, frame.ret, 0, Math.min(outSize, 4096))
			push(result)
			if (sent && val(sent) > 0n && result.v !== undefined && val(result) === 0n) {
				const held = mk('BALANCE', [], undefined, { kind: 'balance', address: frame.address })
				guards.push({ step: i, pc, frame, cond: mk('LT', [held, sent], ZERO.slice(1) + '1'), truth: true })
			}
		} else if (op === 'CREATE' || op === 'CREATE2') {
			for (let k = 0; k < (op === 'CREATE' ? 3 : 4); k++) pop()
			const result = mk('CREATE')
			if (next !== undefined && next.depth > depth) {
				frame.pending = { result, outAt: 0, outSize: 0 }
				frame = open({
					address: `create#${i}`,
					code: `create#${i}`,
					root: false,
					parent: frame,
					step: i + 1,
					input: new Region(),
					caller: mk('ADDRESS', [], frame.address.slice(2).padStart(64, '0')),
					value: zero,
				})
				continue
			}
			push(result)
		}

		// Frame exit: hand memory to the parent as return data and undo writes of a failed frame.
		if (next !== undefined && next.depth < depth && frame.parent) {
			const parent = frame.parent
			const { result, outAt, outSize } = parent.pending
			const ret = new Region()
			if (op === 'RETURN' || op === 'REVERT') {
				const [at, size] = [num(pop()), num(pop())]
				ret.copy(0, frame.mem, at, size)
				parent.mem.copy(outAt, ret, 0, Math.min(size, outSize))
			}
			result.v = next.stack.at(-1)
			if (val(result) === 0n) {
				for (const [key, before] of frame.journal.reverse()) before ? storage.set(key, before) : storage.delete(key)
			} else parent.journal.push(...frame.journal)
			parent.ret = ret
			parent.stack.push(result)
			frame = parent
		}
	}
	return { guards, calls, halt }
}

/**
 * Keeps byte provenance through the mask-and-merge code compilers emit when copying unaligned data by words.
 * @param {string} op @param {Node[]} args @returns {Node | undefined}
 */
function splice(op, [a, b]) {
	if ((op !== 'AND' && op !== 'OR') || a.v === undefined || b.v === undefined) return undefined
	const at = (node, i) => (node.bytes ? node.bytes[i] : node.op === 'CONST' ? undefined : [node, i])
	const byteOf = (node, i) => node.v.slice(i * 2, i * 2 + 2)
	const bytes = []
	for (let i = 0; i < WORD; i++) {
		const [x, y] = [byteOf(a, i), byteOf(b, i)]
		if (op === 'AND') {
			if (x === '00' && !at(a, i)) bytes.push(undefined)
			else if (y === '00' && !at(b, i)) bytes.push(undefined)
			else if (x === 'ff' && !a.bytes) bytes.push(at(b, i))
			else if (y === 'ff' && !b.bytes) bytes.push(at(a, i))
			else if (x === '00' && !a.bytes) bytes.push(undefined)
			else if (y === '00' && !b.bytes) bytes.push(undefined)
			else return undefined
		} else if (x !== '00' && y !== '00') return undefined
		else {
			// Both zero: the side carrying byte provenance is the data, the other is the mask-out.
			const from = x !== '00' || (y === '00' && a.bytes) ? a : b
			bytes.push(at(from, i) ?? (x === y ? undefined : [from, i]))
		}
	}
	const region = new Region()
	for (const [i, byte] of bytes.entries()) if (byte) region.bytes.set(i, byte)
	return region.read(0)
}

/** Fills a range with a value whose origin is not an input. */
function opaque(region, at, size, node) {
	for (let i = 0; i < size; i++) region.bytes.set(at + i, [{ ...node, args: [] }, i % WORD])
}
