import { evaluate } from './evaluate.js'
import { val } from './shadow.js'

/**
 * Backward solver: given a branch condition and the outcome wanted, propose one-input changes.
 * It may propose wrong answers (aliasing, wrap-around, later checks); every proposal is replayed on the
 * engine before it is reported, so soundness never rests on this file.
 *
 * @typedef {import('./shadow.js').Node} Node
 * @typedef {{shift: bigint, bits: bigint}} View Bit range of the input word that the condition looks at.
 * @typedef {{node: Node, leaf: import('./shadow.js').Leaf, value: bigint, view: View}} Proposal
 */

const MAX = (1n << 256n) - 1n
const FULL = { shift: 0n, bits: 256n }
const MUTABLE = new Set(['calldata', 'storage', 'caller', 'value', 'balance', 'timestamp', 'number'])
const COMPARE = new Set(['LT', 'GT', 'SLT', 'SGT', 'EQ'])
const signed = (x) => BigInt.asIntN(256, x)

/** Log2 of a power of two, or undefined. */
const log2 = (x) => (x > 0n && (x & (x - 1n)) === 0n ? BigInt(x.toString(2).length - 1) : undefined)

/**
 * @param {Node} cond @param {boolean} truth Outcome wanted.
 * @returns {Proposal[]}
 */
export function proposeFlip(cond, truth) {
	/** @type {Proposal[]} */
	const out = []
	flip(cond, truth, out, 0)
	const seen = new Set()
	const solved = keep(cond, truth, out, seen)
	return [...solved, ...keep(cond, truth, searchInputs(cond, truth, solved), seen)]
}

/** Drops duplicates, no-ops and proposals that leave the branch where it was. */
const keep = (cond, truth, proposals, seen) =>
	proposals.filter((p) => {
		const key = `${leafKey(p.leaf)}:${p.value}`
		if (p.value === val(p.node) || seen.has(key)) return false
		seen.add(key)
		return (evaluate(cond, p.node, p.value) !== 0n) === truth
	})

/**
 * Inversion moves one occurrence of an input at a time, so it cannot solve `a * x + a`. For inputs left unsolved,
 * search the recorded expression numerically: towards zero, then upwards by doubling. This costs no replays.
 */
function searchInputs(cond, truth, solved) {
	const out = []
	const inputs = new Set()
	const visited = new Set()
	const collect = (node) => {
		if (visited.has(node) || visited.size > 512) return
		visited.add(node)
		if (node.leaf && MUTABLE.has(node.leaf.kind)) inputs.add(node)
		node.args.forEach(collect)
	}
	collect(cond)
	for (const node of inputs) {
		// A storage word may pack several fields, so a whole-word search could name the wrong one.
		if (node.leaf.kind === 'caller' || node.leaf.kind === 'storage' || solved.some((p) => p.node === node)) continue
		const holds = (v) => (evaluate(cond, node, v) !== 0n) === truth
		let good = holds(0n) ? 0n : undefined
		for (let v = val(node) * 2n; good === undefined && v > 0n && v <= MAX; v *= 2n) if (holds(v)) good = v
		if (good === undefined) continue
		let bad = val(node)
		while (good - bad > 1n || bad - good > 1n) {
			const middle = (good + bad) / 2n
			if (holds(middle)) good = middle
			else bad = middle
		}
		out.push({ node, leaf: node.leaf, value: good, view: FULL })
	}
	return out
}

/** @param {import('./shadow.js').Leaf} leaf */
export const leafKey = (leaf) => [leaf.kind, leaf.address ?? '', leaf.slot ?? leaf.offset ?? ''].join(':')

function flip(node, truth, out, depth) {
	if (depth > 48) return
	const [a, b] = node.args
	const go = (n, t) => flip(n, t, out, depth + 1)
	const set = (n, want) => assign(n, want, FULL, out, depth + 1)
	if (node.op === 'ISZERO') return go(a, !truth)
	if (COMPARE.has(node.op)) {
		const sign = node.op[0] === 'S' && node.op !== 'SUB'
		const read = (n) => (sign ? signed(val(n)) : val(n))
		const [x, y] = [read(a), read(b)]
		if (node.op === 'EQ') {
			for (const [product, other] of [
				[a, b],
				[b, a],
			])
				mulCheck(product, other, set)
			if (truth) return void (set(a, y), set(b, x))
			return void (set(a, y === 0n ? 1n : 0n), set(b, x === 0n ? 1n : 0n), set(a, y + 1n), set(b, x + 1n))
		}
		const less = node.op.endsWith('LT')
		const [low, high, lo, hi] = less ? [a, b, x, y] : [b, a, y, x]
		if (!truth) wrapCheck(low, high, set)
		// low < high must hold (truth) or must stop holding.
		return truth ? void (set(low, hi - 1n), set(high, lo + 1n)) : void (set(low, hi), set(high, lo))
	}
	if ((node.op === 'AND' || node.op === 'OR') && isBool(a) && isBool(b)) return void (go(a, truth), go(b, truth))
	if (node.op === 'SUB' || node.op === 'XOR') {
		if (!truth) return void (set(a, val(b)), set(b, val(a)))
		return void set(a, val(b) + 1n)
	}
	set(node, truth ? 1n : 0n)
}

const isBool = (n) =>
	n.op === 'ISZERO' || COMPARE.has(n.op) || ((n.op === 'AND' || n.op === 'OR') && n.args.every(isBool))

/** Checked `a - b` tests `a - b > a`; checked `a + b` tests `a > a + b`. Solve the real relation instead. */
function wrapCheck(low, high, set) {
	if (high.op === 'SUB' && high.args[0] === low) {
		set(high.args[1], val(low))
		set(low, val(high.args[1]))
	}
	if (low.op === 'ADD' && low.args.includes(high)) {
		const other = low.args[0] === high ? low.args[1] : low.args[0]
		set(other, MAX - val(high))
		set(high, MAX - val(other))
	}
}

/** Checked `a * b` tests `a * b / a == b`. */
function mulCheck(quotient, other, set) {
	if (quotient.op !== 'DIV' || quotient.args[0].op !== 'MUL') return
	const divisor = quotient.args[1]
	if (!quotient.args[0].args.includes(divisor)) return
	if (val(divisor)) set(other, MAX / val(divisor))
	if (val(other)) set(divisor, MAX / val(other))
}

/** Proposes inputs that would make `node` equal `want`, holding everything else fixed. */
function assign(node, want, view, out, depth) {
	want &= MAX
	if (depth > 48 || out.length > 64) return
	if (node.leaf) {
		if (MUTABLE.has(node.leaf.kind)) {
			// A shifted view is a packed field only in storage. Elsewhere `a >> 1` is arithmetic on the whole input.
			out.push({
				node,
				leaf: node.leaf,
				value: want,
				view: node.leaf.kind === 'storage' || view.shift === 0n ? view : FULL,
			})
		}
		return
	}
	const [a, b] = node.args
	const go = (n, w, v = FULL) => w >= 0n && w <= MAX && assign(n, w, v, out, depth + 1)
	const y = b && val(b)
	const x = a && val(a)
	switch (node.op) {
		case 'ADD':
			return void (go(a, (want - y) & MAX), go(b, (want - x) & MAX))
		case 'SUB':
			return void (go(a, (want + y) & MAX), go(b, (x - want) & MAX))
		case 'MUL':
			if (y) for (const w of new Set([want / y, (want + y - 1n) / y])) go(a, w)
			if (x) for (const w of new Set([want / x, (want + x - 1n) / x])) go(b, w)
			return
		case 'DIV': {
			const shift = log2(y)
			if (shift !== undefined)
				return go(a, (want << shift) | (x & (y - 1n)), { shift: view.shift + shift, bits: view.bits })
			go(a, want * y)
			if (want) go(b, x / want)
			return
		}
		case 'SHR':
			return go(b, (want << x) | (y & ((1n << x) - 1n)), { shift: view.shift + x, bits: view.bits })
		case 'SHL':
			// Round both ways: the comparison above decides which neighbour satisfies the branch.
			return void (go(b, want >> x), go(b, (want + (1n << x) - 1n) >> x))
		case 'AND':
			for (const [mask, m, other, o] of [
				[a, x, b, y],
				[b, y, a, x],
			]) {
				if (other.op === 'CONST' || (want & ~m & MAX) !== 0n) continue
				const low = m === 0n ? 0n : log2(m & -m)
				const width = m === 0n ? undefined : log2((m >> low) + 1n)
				const narrowed =
					width === undefined ? view : { shift: view.shift + low, bits: width < view.bits ? width : view.bits }
				if (mask.op !== 'CONST' && !(width !== undefined)) continue
				go(other, (o & ~m & MAX) | want, narrowed)
			}
			return
		case 'OR':
			if ((want & y) === y) go(a, want & ~y & MAX)
			if ((want & x) === x) go(b, want & ~x & MAX)
			return
		case 'NOT':
			return go(a, ~want & MAX)
		case 'SIGNEXTEND':
		case 'BYTE':
			return node.op === 'SIGNEXTEND' ? go(b, want) : undefined
		case 'ISZERO':
		case 'LT':
		case 'GT':
		case 'SLT':
		case 'SGT':
		case 'EQ':
			return want <= 1n ? flip(node, want === 1n, out, depth + 1) : undefined
	}
}
