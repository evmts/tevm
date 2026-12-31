import { val } from './shadow.js'

/**
 * Optional per-address metadata. Everything works without it; names replace slots and byte offsets when given.
 * @typedef {{name?: string, abi?: readonly any[], selectors?: Record<string, any>, storageLayout?: {storage: any[], types: Record<string, any>}}} ContractInfo
 * @typedef {Record<string, ContractInfo>} Contracts Keyed by lowercase address.
 */

const INFIX = {
	ADD: '+',
	SUB: '-',
	MUL: '*',
	DIV: '/',
	MOD: '%',
	LT: '<',
	GT: '>',
	SLT: '<',
	SGT: '>',
	EQ: '==',
	AND: '&',
	OR: '|',
	SHR: '>>',
	SHL: '<<',
}
const NEGATED = { LT: '>=', GT: '<=', SLT: '>=', SGT: '<=', EQ: '!=' }
const SIMPLE = { caller: 'msg.sender', value: 'msg.value', timestamp: 'block.timestamp', number: 'block.number' }

/** Number of head words used by an ABI parameter, or undefined when it is dynamic. */
function headWords(param) {
	const array = /^(.*)\[(\d*)\]$/.exec(param.type)
	if (array) {
		if (array[2] === '') return undefined
		const inner = headWords({ ...param, type: array[1] })
		return inner === undefined ? undefined : inner * Number(array[2])
	}
	if (param.type === 'string' || param.type === 'bytes') return undefined
	if (param.type === 'tuple') {
		let total = 0
		for (const part of param.components) {
			const words = headWords(part)
			if (words === undefined) return undefined
			total += words
		}
		return total
	}
	return 1
}

/** @returns {{name: string, type: string}} */
function calldataName(offset, fn) {
	let at = 4
	for (const [i, param] of (fn?.inputs ?? []).entries()) {
		const words = headWords(param)
		const name = param.name || `arg${i}`
		if (offset === at && words === 1) return { name, type: param.type }
		if (offset >= at && offset < at + (words ?? 1) * 32)
			return { name: words === undefined ? `${name} (offset word)` : `${name}+${offset - at}`, type: 'uint256' }
		at += (words ?? 1) * 32
	}
	return { name: `calldata[${offset}..${offset + 32}]`, type: 'uint256' }
}

/** @param {any} type @param {bigint} raw */
function show(type, raw) {
	if (type === 'address' || /^contract /.test(type))
		return `0x${(raw & ((1n << 160n) - 1n)).toString(16).padStart(40, '0')}`
	if (type === 'bool') return raw === 0n ? 'false' : raw === 1n ? 'true' : String(raw)
	const int = /^int(\d*)$/.exec(type)
	if (int) return String(BigInt.asIntN(Number(int[1] || 256), raw))
	if (type === 'bytes32' || raw > 1n << 192n) return `0x${raw.toString(16).padStart(64, '0')}`
	return String(raw)
}

/** Names a storage word from the expression that computed its slot. */
function storageName(slotNode, view, info) {
	const layout = info?.storageLayout
	const shift = Number(view.shift)
	const typeOf = (id) => layout?.types[id]
	const member = (items, slot, inWord) => {
		const inSlot = items.filter((item) => BigInt(item.slot) === slot)
		return inSlot.find((item) => item.offset * 8 === inWord)
	}
	/** `container`: the slot belongs to a mapping or array, which never shares its slot. @returns {{name: string, type?: any}} */
	const walk = (node, extra, container = false) => {
		if (node.op === 'KECCAK256' && node.args.length === 2) {
			const base = walk(node.args[1], 0n, true)
			const isMap = base.type?.encoding === 'mapping'
			const keyType = isMap ? typeOf(base.type.key)?.label : undefined
			const key = show(
				keyType ?? (val(node.args[0]) >> 96n && val(node.args[0]) < 1n << 160n ? 'address' : 'uint256'),
				val(node.args[0]),
			)
			return within({ name: `${base.name}[${key}]`, type: isMap ? typeOf(base.type.value) : undefined }, extra)
		}
		if (node.op === 'KECCAK256' && node.args.length === 1) {
			const base = walk(node.args[0], 0n, true)
			const item = base.type?.encoding === 'dynamic_array' ? typeOf(base.type.base) : undefined
			const size = item ? (BigInt(item.numberOfBytes) + 31n) / 32n : 1n
			return within({ name: `${base.name}[${extra / size}]`, type: item }, extra % size)
		}
		if (node.op === 'ADD') {
			const [a, b] = node.args
			if (holdsHash(a)) return walk(a, extra + val(b), container)
			if (holdsHash(b)) return walk(b, extra + val(a), container)
		}
		const slot = val(node) + extra
		const found = layout && member(layout.storage, slot, container ? 0 : shift)
		if (found) return within({ name: found.label, type: typeOf(found.type) }, 0n)
		return { name: slot < 1n << 64n ? `slot ${slot}` : `slot 0x${slot.toString(16)}` }
	}
	const within = (item, extra) => {
		if (item.type?.members) {
			const part = member(item.type.members, extra, shift)
			if (part) return { name: `${item.name}.${part.label}`, type: typeOf(part.type) }
		}
		return extra === 0n ? item : { name: `${item.name}+${extra}` }
	}
	const found = walk(slotNode, 0n)
	const { type } = found
	const name = type?.encoding === 'dynamic_array' ? `${found.name}.length` : found.name
	const bits = shift || view.bits < 256n ? ` bits ${shift}..${shift + Number(view.bits)}` : ''
	return {
		name: type ? name : `${name}${bits && !(view.bits === 160n && !shift) ? bits : ''}`,
		type: type?.label ?? (view.bits === 160n ? 'address' : 'uint256'),
	}
}

const holdsHash = (node, depth = 0) =>
	node.op === 'KECCAK256' || (node.op === 'ADD' && depth < 6 && node.args.some((n) => holdsHash(n, depth + 1)))

/** @param {Contracts} contracts @param {{to: string, data?: string}} call */
export function createLabeler(contracts, call) {
	const info = (address) => contracts[address?.toLowerCase()]
	const contractName = (address) => info(address)?.name ?? address
	const abiFor = (address, selector) => info(address)?.selectors?.[selector]
	const rootFunction = Object.values(contracts)
		.map((c) => c.selectors?.[call.data?.slice(0, 10) ?? ''])
		.find(Boolean)
	const rootAbi = abiFor(call.to, call.data?.slice(0, 10)) ?? rootFunction

	const input = (leaf, view = { shift: 0n, bits: 256n }) => {
		if (leaf.kind === 'calldata') return calldataName(leaf.offset, rootAbi)
		if (leaf.kind === 'storage') {
			const { name, type } = storageName(leaf.slotNode, view, info(leaf.address))
			return { name: `${contractName(leaf.address)}.${name}`, type }
		}
		if (leaf.kind === 'balance') return { name: `${contractName(leaf.address)}.balance`, type: 'uint256' }
		if (leaf.kind === 'codesize') return { name: `${contractName(leaf.address)}.code.length`, type: 'uint256' }
		return { name: SIMPLE[leaf.kind] ?? leaf.kind, type: leaf.kind === 'caller' ? 'address' : 'uint256' }
	}
	const field = (raw, view) => (raw >> view.shift) & ((1n << view.bits) - 1n)

	/** Sees through masks and shifts that select a packed storage field; other shifts are arithmetic and stay visible. */
	const peel = (node, view) => {
		const found = select(node, view)
		return found.node.leaf?.kind === 'storage' || found.view.shift === 0n ? found : { node, view }
	}
	const select = (node, view) => {
		const [a, b] = node.args
		if (node.leaf) return { node, view }
		if (node.op === 'AND')
			for (const [mask, other] of [
				[a, b],
				[b, a],
			]) {
				const m = val(mask)
				if (other.op === 'CONST' || m === 0n || (m & (m + 1n)) !== 0n) continue
				const bits = BigInt(m.toString(2).length)
				return select(other, { shift: view.shift, bits: bits < view.bits ? bits : view.bits })
			}
		if (node.op === 'SHR' && a.op === 'CONST') return select(b, { shift: view.shift + val(a), bits: view.bits })
		if (node.op === 'DIV' && val(b) > 0n && (val(b) & (val(b) - 1n)) === 0n && holdsStorage(a))
			return select(a, { shift: view.shift + BigInt(val(b).toString(2).length - 1), bits: view.bits })
		return { node, view }
	}
	const holdsStorage = (node) => node.leaf?.kind === 'storage'

	const expr = (node, depth = 0) => {
		const { node: core, view } = peel(node, { shift: 0n, bits: 256n })
		if (core.leaf) {
			const { name, type } = input(core.leaf, view)
			return `${name} (${show(type, field(val(core), view))})`
		}
		if (node.op === 'CONST' || depth > 3) return show('uint256', val(node))
		if (node.op === 'SHR' || node.op === 'SHL')
			return `(${expr(node.args[1], depth + 1)} ${INFIX[node.op]} ${expr(node.args[0], depth + 1)})`
		if (node.op in INFIX) return `(${expr(node.args[0], depth + 1)} ${INFIX[node.op]} ${expr(node.args[1], depth + 1)})`
		if (node.op === 'KECCAK256') return `keccak256(…) (${show('bytes32', val(node))})`
		return show('uint256', val(node))
	}
	/** Renders what was observed at a branch, in the direction that led to the failure. */
	const condition = (node, truth) => {
		const [a, b] = node.args
		if (node.op === 'ISZERO') return condition(a, !truth)
		if (node.op in NEGATED) {
			const [low, high] = node.op.endsWith('LT') ? [a, b] : [b, a]
			if (truth && high.op === 'SUB' && high.args[0] === low) return `${expr(low)} < ${expr(high.args[1])}`
			if (truth && low.op === 'ADD' && low.args.includes(high)) return `${expr(low).slice(1, -1)} overflows`
			const like = (n) => {
				const { node: core, view } = peel(n, { shift: 0n, bits: 256n })
				return core.leaf && input(core.leaf, view).type
			}
			const side = (n, other) => (!like(n) && like(other) === 'address' ? show('address', val(n)) : expr(n))
			return `${side(a, b)} ${truth ? INFIX[node.op] : NEGATED[node.op]} ${side(b, a)}`
		}
		if (node.op === 'SUB' || node.op === 'XOR') return `${expr(a)} ${truth ? '!=' : '=='} ${expr(b)}`
		return truth ? `${expr(node)} is set` : `${expr(node)} is zero`
	}
	const frameName = (frame) => {
		const word = frame.input.bytes.size ? frame.input.read(0) : undefined
		const selector = word?.v ? `0x${word.v.slice(0, 8)}` : '0x'
		const fn = abiFor(frame.code, selector)?.name ?? (selector === '0x' ? 'fallback' : selector)
		const proxied = frame.code !== frame.address ? ` (as ${contractName(frame.address)})` : ''
		return `${contractName(frame.code)}.${fn}${proxied}`
	}
	return { input, field, show, condition, frameName, contractName, info }
}
