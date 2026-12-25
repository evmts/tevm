import { val } from './shadow.js'

const M = (1n << 256n) - 1n
const s = (x) => BigInt.asIntN(256, x)
const u = (x) => BigInt.asUintN(256, x)
const bit = (x) => (x ? 1n : 0n)
/** Operations worth recomputing. Anything else keeps the value the engine recorded. */
const RUN = {
	ADD: (a, b) => u(a + b),
	SUB: (a, b) => u(a - b),
	MUL: (a, b) => u(a * b),
	DIV: (a, b) => (b ? a / b : 0n),
	MOD: (a, b) => (b ? a % b : 0n),
	SDIV: (a, b) => (b ? u(s(a) / s(b)) : 0n),
	SMOD: (a, b) => (b ? u(s(a) % s(b)) : 0n),
	ADDMOD: (a, b, n) => (n ? (a + b) % n : 0n),
	MULMOD: (a, b, n) => (n ? (a * b) % n : 0n),
	LT: (a, b) => bit(a < b),
	GT: (a, b) => bit(a > b),
	SLT: (a, b) => bit(s(a) < s(b)),
	SGT: (a, b) => bit(s(a) > s(b)),
	EQ: (a, b) => bit(a === b),
	ISZERO: (a) => bit(a === 0n),
	AND: (a, b) => a & b,
	OR: (a, b) => a | b,
	XOR: (a, b) => a ^ b,
	NOT: (a) => M ^ a,
	SHL: (n, x) => (n > 255n ? 0n : u(x << n)),
	SHR: (n, x) => (n > 255n ? 0n : x >> n),
	SAR: (n, x) => u(s(x) >> (n > 255n ? 255n : n)),
	BYTE: (i, x) => (i > 31n ? 0n : (x >> (8n * (31n - i))) & 255n),
	SIGNEXTEND: (k, x) => (k > 30n ? x : u(BigInt.asIntN(Number(8n * (k + 1n)), x))),
}

/**
 * Recomputes a recorded expression with one input replaced. Used to discard changes that would not alter the
 * branch at all, such as an ABI decoder comparing a word with its own cleaned copy.
 * @param {import('./shadow.js').Node} node @param {import('./shadow.js').Node} input @param {bigint} value
 */
export function evaluate(node, input, value) {
	const memo = new Map([[input, value]])
	const visit = (n) => {
		const known = memo.get(n)
		if (known !== undefined) return known
		const args = n.op in RUN ? n.args.map(visit) : []
		const result = args.length && n.args.some((arg, i) => args[i] !== val(arg)) ? RUN[n.op](...args) : val(n)
		memo.set(n, result)
		return result
	}
	return visit(node)
}
