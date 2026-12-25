// A speculative EVM. It never produces a result anyone sees: it only predicts
// which accounts, code, and storage slots the real engine is about to need.
//
// A normal EVM must stop at the first missing storage slot. The scout does not.
// An unread value becomes `undefined` ("unknown"), unknowns propagate through the
// stack, memory, call data, and return data, and execution continues. At a branch
// on an unknown condition it discards a side that only reverts, otherwise it
// follows both. Every key whose address is still computable is therefore found in
// one pass, and the number of network rounds becomes the depth of the data
// dependency chain instead of the number of keys.
import { keccak256 } from 'viem'

const MASK = (1n << 256n) - 1n
const SIGN = 1n << 255n
const ADDR = (1n << 160n) - 1n
const MAX_MEMORY = 1 << 22

const signed = (x) => (x & SIGN ? x - (1n << 256n) : x)
const bool = (x) => (x ? 1n : 0n)
export const toAddress = (x) => `0x${(x & ADDR).toString(16).padStart(40, '0')}`
export const toSlot = (x) => `0x${x.toString(16).padStart(64, '0')}`

export const hexToBytes = (hex) => {
	const out = new Uint8Array((hex.length - 2) >> 1)
	for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.substr(2 + i * 2, 2), 16)
	return out
}

const expMod = (base, exponent) => {
	let result = 1n
	while (exponent > 0n) {
		if (exponent & 1n) result = (result * base) & MASK
		base = (base * base) & MASK
		exponent >>= 1n
	}
	return result
}

// Pure operators with every operand known. Index is the opcode; [arity, fn].
const PURE = []
PURE[0x01] = [2, (a, b) => (a + b) & MASK]
PURE[0x02] = [2, (a, b) => (a * b) & MASK]
PURE[0x03] = [2, (a, b) => (a - b) & MASK]
PURE[0x04] = [2, (a, b) => (b === 0n ? 0n : a / b)]
PURE[0x05] = [2, (a, b) => (b === 0n ? 0n : (signed(a) / signed(b)) & MASK)]
PURE[0x06] = [2, (a, b) => (b === 0n ? 0n : a % b)]
PURE[0x07] = [2, (a, b) => (b === 0n ? 0n : (signed(a) % signed(b)) & MASK)]
PURE[0x08] = [3, (a, b, n) => (n === 0n ? 0n : (a + b) % n)]
PURE[0x09] = [3, (a, b, n) => (n === 0n ? 0n : (a * b) % n)]
PURE[0x0a] = [2, expMod]
PURE[0x0b] = [2, (k, x) => (k > 30n ? x : BigInt.asIntN(Number(k) * 8 + 8, x) & MASK)]
PURE[0x10] = [2, (a, b) => bool(a < b)]
PURE[0x11] = [2, (a, b) => bool(a > b)]
PURE[0x12] = [2, (a, b) => bool(signed(a) < signed(b))]
PURE[0x13] = [2, (a, b) => bool(signed(a) > signed(b))]
PURE[0x14] = [2, (a, b) => bool(a === b)]
PURE[0x15] = [1, (a) => bool(a === 0n)]
PURE[0x16] = [2, (a, b) => a & b]
PURE[0x17] = [2, (a, b) => a | b]
PURE[0x18] = [2, (a, b) => a ^ b]
PURE[0x19] = [1, (a) => ~a & MASK]
PURE[0x1a] = [2, (i, x) => (i > 31n ? 0n : (x >> (248n - i * 8n)) & 255n)]
PURE[0x1b] = [2, (s, x) => (s > 255n ? 0n : (x << s) & MASK)]
PURE[0x1c] = [2, (s, x) => (s > 255n ? 0n : x >> s)]
PURE[0x1d] = [2, (s, x) => (signed(x) >> (s > 255n ? 255n : s)) & MASK]

/** Bytes plus a parallel map of which bytes are unknown. Reads past the end are zero. */
class Buffer8 {
	constructor(bytes = new Uint8Array(0), unknown = new Uint8Array(bytes.length)) {
		this.bytes = bytes
		this.unknown = unknown
	}
	clone() {
		return new Buffer8(this.bytes.slice(), this.unknown.slice())
	}
	grow(size) {
		if (size <= this.bytes.length) return
		const next = Math.max(size, this.bytes.length * 2, 256)
		const bytes = new Uint8Array(next)
		const unknown = new Uint8Array(next)
		bytes.set(this.bytes)
		unknown.set(this.unknown)
		this.bytes = bytes
		this.unknown = unknown
	}
	word(at) {
		let value = 0n
		for (let part = 0; part < 4; part++) {
			let hi = 0
			let lo = 0
			for (let i = 0; i < 8; i++) {
				const p = at + part * 8 + i
				if (this.unknown[p]) return undefined
				const byte = this.bytes[p] ?? 0
				if (i < 4) hi = hi * 256 + byte
				else lo = lo * 256 + byte
			}
			value = (value << 64n) | (BigInt(hi) << 32n) | BigInt(lo)
		}
		return value
	}
	setWord(at, value) {
		this.grow(at + 32)
		if (value === undefined) {
			this.unknown.fill(1, at, at + 32)
			return
		}
		this.unknown.fill(0, at, at + 32)
		for (let i = 28; i >= 0; i -= 4) {
			const n = Number(value & 0xffffffffn)
			value >>= 32n
			this.bytes[at + i] = n >>> 24
			this.bytes[at + i + 1] = n >>> 16
			this.bytes[at + i + 2] = n >>> 8
			this.bytes[at + i + 3] = n
		}
	}
	slice(at, size) {
		const out = new Buffer8(new Uint8Array(size))
		out.bytes.set(this.bytes.subarray(at, at + size))
		out.unknown.set(this.unknown.subarray(at, at + size))
		return out
	}
	/** Copy `size` bytes from `source`; an unknown source offset marks the range unknown. */
	copy(at, source, from, size) {
		this.grow(at + size)
		this.bytes.fill(0, at, at + size)
		this.unknown.fill(from === undefined ? 1 : 0, at, at + size)
		if (from === undefined || from >= source.bytes.length) return
		this.bytes.set(source.bytes.subarray(from, from + size), at)
		this.unknown.set(source.unknown.subarray(from, from + size), at)
	}
	hash(at, size) {
		this.grow(at + size)
		if (this.unknown.subarray(at, at + size).includes(1)) return undefined
		return BigInt(keccak256(this.bytes.subarray(at, at + size)))
	}
}

/** Decoded code with lazily computed jump destinations and revert-only blocks. */
export class Program {
	constructor(bytes) {
		this.bytes = bytes
		this.buffer = new Buffer8(bytes)
		this.pushes = new Map()
		this.doomed = new Map()
		this.jumps = new Uint8Array(bytes.length)
		for (let pc = 0; pc < bytes.length; pc++) {
			const op = bytes[pc]
			if (op === 0x5b) this.jumps[pc] = 1
			else if (op >= 0x60 && op <= 0x7f) pc += op - 0x5f
		}
	}
	push(pc, size) {
		let value = this.pushes.get(pc)
		if (value === undefined) {
			value = 0n
			for (let i = 1; i <= size; i++) value = (value << 8n) | BigInt(this.bytes[pc + i] ?? 0)
			this.pushes.set(pc, value)
		}
		return value
	}
	/** Whether straight-line execution from `pc` can only revert, without observing state first. */
	reverts(pc) {
		const known = this.doomed.get(pc)
		if (known !== undefined) return known
		let at = pc
		let constant
		let result = false
		for (let i = 0; i < 128; i++) {
			const op = this.bytes[at]
			if (op === undefined || op === 0x00 || op === 0xf3 || op === 0xff) break
			if (op === 0xfd || op === 0xfe) {
				result = true
				break
			}
			if (op === 0x57 || op === 0x54 || op === 0x55 || (op >= 0xf0 && op <= 0xfa)) break
			if (op === 0x56) {
				if (constant === undefined || !this.jumps[Number(constant)]) break
				at = Number(constant)
				constant = undefined
				continue
			}
			constant = op >= 0x60 && op <= 0x7f ? this.push(at, op - 0x5f) : undefined
			at += op >= 0x60 && op <= 0x7f ? op - 0x5e : 1
		}
		this.doomed.set(pc, result)
		return result
	}
}

const cloneFrame = (f) => ({ ...f, stack: f.stack.slice(), memory: f.memory.clone(), forks: new Map(f.forks) })
const clonePath = (p) => ({
	frames: p.frames.map(cloneFrame),
	storage: new Map(p.storage),
	journal: p.journal.slice(),
	transient: new Map(p.transient),
	certain: p.certain,
})

const makeFrame = (program, address, caller, value, input, extra) => ({
	program,
	address,
	caller,
	value,
	input,
	pc: 0,
	stack: [],
	memory: new Buffer8(),
	returned: new Buffer8(),
	// Unknown branches seen: pc -> [barren visits, known decisions at the last visit].
	forks: new Map(),
	decisions: 0,
	journalStart: 0,
	outAt: 0,
	outSize: 0,
	...extra,
})

/** Storage writes are journaled so that a reverted call frame leaves no trace. */
const write = (path, key, value) => {
	path.journal.push([key, path.storage.has(key), path.storage.get(key)])
	path.storage.set(key, value)
}
const rollback = (path, mark) => {
	while (path.journal.length > mark) {
		const [key, had, value] = path.journal.pop()
		if (had) path.storage.set(key, value)
		else path.storage.delete(key)
	}
}

/**
 * Predict the state keys a call will read.
 *
 * `read(kind, address, slot)` returns the value when known (`storage`: bigint,
 * `code`: Program, `balance`: bigint, `codeHash`: bigint), `undefined` when only
 * the upstream knows it, or a promise that settles to either.
 *
 * @param {{
 *   from: bigint, to: bigint | undefined, value: bigint, data: Uint8Array,
 *   read: (kind: string, address: string, slot?: string) => any,
 *   block: Record<string, bigint | undefined>,
 *   maxSteps?: number, maxPaths?: number, maxUnknownLoops?: number,
 * }} options
 * @returns {Promise<{ misses: Map<string, { kind: string, address: string, slot?: string, certain: boolean }>, steps: number, paths: number, complete: boolean, limited: boolean }>}
 */
export async function scout(options) {
	const { from, to, value, data, read, block, maxSteps = 400_000, maxPaths = 64, maxUnknownLoops = 1 } = options
	const misses = new Map()
	let steps = 0
	let paths = 1
	let complete = false
	let limited = false
	// Each unknown branch forks once per calling context, so paths stay linear in program size.
	const forked = new Set()

	const miss = (path, kind, address, slot) => {
		const key = `${kind}:${address}:${slot ?? ''}`
		const seen = misses.get(key)
		if (!seen) misses.set(key, { kind, address, slot, certain: path.certain })
		else if (path.certain) seen.certain = true
		return undefined
	}
	const input = new Buffer8(data)
	const first = {
		frames: [],
		storage: new Map(),
		journal: [],
		transient: new Map(),
		// True until the path depends on a guess about an unknown value.
		certain: true,
	}
	if (to === undefined) {
		// Creation: run the init code at a placeholder address.
		first.frames.push(makeFrame(new Program(data), ADDR, from, value, new Buffer8(), { fresh: true }))
	} else {
		let program = read('code', toAddress(to))
		if (program instanceof Promise) program = await program
		if (!program) {
			miss(first, 'code', toAddress(to))
			return { misses, steps, paths, complete, limited }
		}
		first.frames.push(makeFrame(program, to, from, value, input))
	}
	const pending = [first]

	/** Finish the innermost call. Returns false when the whole path is done. */
	const leave = (path, output, success) => {
		const done = path.frames.pop()
		if (!success) rollback(path, done.journalStart)
		const parent = path.frames.at(-1)
		if (!parent) return false
		if (done.create) {
			parent.returned = success ? new Buffer8() : output
			parent.stack.push(success ? undefined : 0n)
			return true
		}
		parent.returned = output
		const size = Math.min(done.outSize, output.bytes.length)
		if (size > 0) parent.memory.copy(done.outAt, output, 0, size)
		parent.stack.push(success ? 1n : 0n)
		return true
	}

	/** Run one path until it ends, dies on an unusable unknown, or spends the budget. */
	const run = async (path) => {
		let f = path.frames.at(-1)
		const known = (x) => (x === undefined || x > MAX_MEMORY ? undefined : Number(x))
		while (true) {
			if (++steps > maxSteps) return false
			const { program, stack, memory } = f
			const op = program.bytes[f.pc] ?? 0

			const pure = PURE[op]
			if (pure !== undefined) {
				const [arity, apply] = pure
				const a = stack.pop()
				const b = arity > 1 ? stack.pop() : 0n
				const c = arity > 2 ? stack.pop() : 0n
				if (a !== undefined && b !== undefined && c !== undefined) stack.push(apply(a, b, c))
				// Zero absorbs an unknown under AND and MUL.
				else if ((op === 0x16 || op === 0x02) && (a === 0n || b === 0n)) stack.push(0n)
				else stack.push(undefined)
				f.pc++
				continue
			}
			if (op >= 0x5f && op <= 0x7f) {
				stack.push(op === 0x5f ? 0n : program.push(f.pc, op - 0x5f))
				f.pc += op - 0x5e
				continue
			}
			if (op >= 0x80 && op <= 0x8f) {
				stack.push(stack[stack.length - (op - 0x7f)])
				f.pc++
				continue
			}
			if (op >= 0x90 && op <= 0x9f) {
				const top = stack.length - 1
				const other = top - (op - 0x8f)
				const held = stack[top]
				stack[top] = stack[other]
				stack[other] = held
				f.pc++
				continue
			}

			switch (op) {
				case 0x00: // STOP
					if (!leave(path, new Buffer8(), true)) return path.certain
					f = path.frames.at(-1)
					continue
				case 0x20: {
					const at = known(stack.pop())
					const size = known(stack.pop())
					stack.push(at === undefined || size === undefined ? undefined : memory.hash(at, size))
					break
				}
				case 0x30:
					stack.push(f.fresh ? undefined : f.address)
					break
				case 0x31:
				case 0x3b:
				case 0x3f: {
					const target = stack.pop()
					if (target === undefined) {
						stack.push(undefined)
						break
					}
					const kind = op === 0x31 ? 'balance' : op === 0x3b ? 'code' : 'codeHash'
					let result = read(kind, toAddress(target))
					if (result instanceof Promise) result = await result
					if (result === undefined) miss(path, op === 0x3b ? 'code' : 'account', toAddress(target))
					stack.push(op === 0x3b && result ? BigInt(result.bytes.length) : result)
					break
				}
				case 0x32:
					stack.push(from)
					break
				case 0x33:
					stack.push(f.caller)
					break
				case 0x34:
					stack.push(f.value)
					break
				case 0x35: {
					const at = stack.pop()
					stack.push(at === undefined ? undefined : at > MAX_MEMORY ? 0n : f.input.word(Number(at)))
					break
				}
				case 0x36:
					stack.push(BigInt(f.input.bytes.length))
					break
				case 0x37:
				case 0x39:
				case 0x3e: {
					const at = known(stack.pop())
					const offset = stack.pop()
					const size = known(stack.pop())
					if (at === undefined || size === undefined) break
					const source = op === 0x37 ? f.input : op === 0x39 ? program.buffer : f.returned
					memory.copy(at, source, offset === undefined ? undefined : Number(offset), size)
					break
				}
				case 0x38:
					stack.push(BigInt(program.bytes.length))
					break
				case 0x3a:
					stack.push(undefined)
					break
				case 0x3c: {
					const target = stack.pop()
					const at = known(stack.pop())
					const offset = stack.pop()
					const size = known(stack.pop())
					if (at === undefined || size === undefined) break
					let result = target === undefined ? undefined : read('code', toAddress(target))
					if (result instanceof Promise) result = await result
					if (target !== undefined && result === undefined) miss(path, 'code', toAddress(target))
					memory.copy(
						at,
						result?.buffer ?? new Buffer8(),
						result && offset !== undefined ? Number(offset) : undefined,
						size,
					)
					break
				}
				case 0x3d:
					stack.push(BigInt(f.returned.bytes.length))
					break
				case 0x40:
				case 0x49:
					stack.pop()
					stack.push(undefined)
					break
				case 0x41:
				case 0x42:
				case 0x43:
				case 0x44:
				case 0x45:
				case 0x46:
				case 0x48:
				case 0x4a:
					stack.push(
						block[
							{
								65: 'coinbase',
								66: 'timestamp',
								67: 'number',
								68: 'prevrandao',
								69: 'gasLimit',
								70: 'chainId',
								72: 'baseFee',
							}[op]
						],
					)
					break
				case 0x47: {
					let result = read('balance', toAddress(f.address))
					if (result instanceof Promise) result = await result
					if (result === undefined) miss(path, 'account', toAddress(f.address))
					stack.push(result)
					break
				}
				case 0x50:
					stack.pop()
					break
				case 0x51: {
					const at = known(stack.pop())
					if (at !== undefined) memory.grow(at + 32)
					stack.push(at === undefined ? undefined : memory.word(at))
					break
				}
				case 0x52: {
					const at = known(stack.pop())
					const word = stack.pop()
					if (at !== undefined) memory.setWord(at, word)
					break
				}
				case 0x53: {
					const at = known(stack.pop())
					const word = stack.pop()
					if (at === undefined) break
					memory.grow(at + 1)
					memory.unknown[at] = word === undefined ? 1 : 0
					memory.bytes[at] = word === undefined ? 0 : Number(word & 255n)
					break
				}
				case 0x54:
				case 0x55: {
					const slot = stack.pop()
					const next = op === 0x55 ? stack.pop() : undefined
					if (slot === undefined) {
						if (op === 0x54) stack.push(undefined)
						break
					}
					const address = toAddress(f.address)
					const key = `${address}:${slot.toString(16)}`
					let current
					if (path.storage.has(key)) current = path.storage.get(key)
					else if (f.fresh) current = 0n
					else {
						current = read('storage', address, toSlot(slot))
						if (current instanceof Promise) current = await current
						// A store also reads: gas and refunds depend on the previous value.
						if (current === undefined) miss(path, 'storage', address, toSlot(slot))
					}
					if (op === 0x54) stack.push(current)
					else write(path, key, next)
					break
				}
				case 0x56: {
					const target = stack.pop()
					if (target === undefined || !program.jumps[Number(target)]) return path.certain && target !== undefined
					f.pc = Number(target)
					continue
				}
				case 0x57: {
					const target = stack.pop()
					const condition = stack.pop()
					if (condition !== undefined) {
						// A known choice between two live sides is what bounds a loop of known length.
						if (!program.reverts(f.pc + 1) && !(target !== undefined && program.reverts(Number(target)))) f.decisions++
						if (condition === 0n) break
						if (target === undefined || !program.jumps[Number(target)]) return path.certain && target !== undefined
						f.pc = Number(target)
						continue
					}
					path.certain = false
					const jump = target !== undefined && program.jumps[Number(target)] ? Number(target) : undefined
					const jumpOk = jump !== undefined && !program.reverts(jump)
					const stayOk = !program.reverts(f.pc + 1)
					if (jumpOk && stayOk) {
						// Revisiting this branch with no known decision in between means that the
						// loop's own length is unknown. Bound how far such a loop is guessed.
						const [barren, decisions] = f.forks.get(f.pc) ?? [-1, f.decisions]
						const visits = decisions === f.decisions ? barren + 1 : 0
						f.forks.set(f.pc, [visits, f.decisions])
						if (visits > maxUnknownLoops) {
							limited = true
							return false
						}
						const context = path.frames.map((x) => `${x.address}@${x.pc}`).join()
						if (paths < maxPaths && !forked.has(context)) {
							forked.add(context)
							paths++
							const other = clonePath(path)
							other.frames.at(-1).pc = jump
							pending.push(other)
						}
						break
					}
					if (jumpOk) {
						f.pc = jump
						continue
					}
					if (!stayOk) return false
					break
				}
				case 0x58:
					stack.push(BigInt(f.pc))
					break
				case 0x59:
					stack.push(BigInt(Math.ceil(memory.bytes.length / 32) * 32))
					break
				case 0x5a:
					stack.push(0x1000000n)
					break
				case 0x5b:
				case 0x5e: {
					if (op === 0x5b) break
					const at = known(stack.pop())
					const source = known(stack.pop())
					const size = known(stack.pop())
					if (at === undefined || size === undefined) break
					memory.copy(
						at,
						source === undefined ? memory : memory.slice(source, size),
						source === undefined ? undefined : 0,
						size,
					)
					break
				}
				case 0x5c: {
					const slot = stack.pop()
					const key = `${f.address}:${slot}`
					stack.push(slot === undefined ? undefined : path.transient.has(key) ? path.transient.get(key) : 0n)
					break
				}
				case 0x5d: {
					const slot = stack.pop()
					const word = stack.pop()
					if (slot !== undefined) path.transient.set(`${f.address}:${slot}`, word)
					break
				}
				case 0xa0:
				case 0xa1:
				case 0xa2:
				case 0xa3:
				case 0xa4:
					stack.length -= op - 0xa0 + 2
					break
				case 0xf0:
				case 0xf5: {
					const sent = stack.pop()
					const at = known(stack.pop())
					const size = known(stack.pop())
					if (op === 0xf5) stack.pop()
					f.pc++
					if (at === undefined || size === undefined || path.frames.length > 64) {
						stack.push(undefined)
						continue
					}
					const init = memory.slice(at, size)
					const child = makeFrame(
						new Program(init.bytes),
						ADDR - BigInt(path.frames.length),
						f.address,
						sent,
						new Buffer8(),
						{
							fresh: true,
							create: true,
							journalStart: path.journal.length,
						},
					)
					child.program.buffer = init
					path.frames.push(child)
					f = child
					continue
				}
				case 0xf1:
				case 0xf2:
				case 0xf4:
				case 0xfa: {
					stack.pop()
					const target = stack.pop()
					const sent = op === 0xf1 || op === 0xf2 ? stack.pop() : 0n
					const inAt = known(stack.pop())
					const inSize = known(stack.pop())
					const outAt = known(stack.pop()) ?? 0
					const outSize = known(stack.pop()) ?? 0
					f.pc++
					const address = target === undefined ? undefined : target & ADDR
					const callData =
						inSize === undefined
							? new Buffer8()
							: inAt === undefined
								? new Buffer8(new Uint8Array(inSize), new Uint8Array(inSize).fill(1))
								: memory.slice(inAt, inSize)
					let callee
					if (address === 4n) {
						f.returned = callData
						if (outSize > 0) memory.copy(outAt, callData, 0, Math.min(outSize, callData.bytes.length))
						stack.push(1n)
						continue
					}
					if (address !== undefined && (address === 0n || address > 0x100n)) {
						callee = read('code', toAddress(address))
						if (callee instanceof Promise) callee = await callee
						if (callee === undefined) miss(path, 'code', toAddress(address))
					}
					if (callee === undefined || path.frames.length > 64) {
						// Unknown callee: assume success and one unknown word or whatever was asked for.
						path.certain = false
						const size = Math.max(outSize, 32)
						f.returned = new Buffer8(new Uint8Array(size), new Uint8Array(size).fill(1))
						if (outSize > 0) memory.copy(outAt, f.returned, 0, outSize)
						stack.push(1n)
						continue
					}
					const delegate = op === 0xf4
					const child = makeFrame(
						callee,
						delegate || op === 0xf2 ? f.address : address,
						delegate ? f.caller : f.address,
						delegate ? f.value : sent,
						callData,
						{
							fresh: delegate || op === 0xf2 ? f.fresh : false,
							journalStart: path.journal.length,
							outAt,
							outSize,
						},
					)
					path.frames.push(child)
					f = child
					continue
				}
				case 0xf3:
				case 0xfd: {
					const at = known(stack.pop())
					const size = known(stack.pop())
					const output =
						at === undefined || size === undefined
							? new Buffer8(new Uint8Array(32), new Uint8Array(32).fill(1))
							: memory.slice(at, size)
					if (!leave(path, output, op === 0xf3)) return path.certain
					f = path.frames.at(-1)
					continue
				}
				default: // INVALID, SELFDESTRUCT, unassigned
					if (!leave(path, new Buffer8(), op === 0xff)) return path.certain
					f = path.frames.at(-1)
					continue
			}
			f.pc++
		}
	}

	while (pending.length > 0 && steps <= maxSteps) {
		const path = pending.shift()
		if (await run(path)) complete = true
	}
	return { misses, steps, paths, complete, limited }
}
