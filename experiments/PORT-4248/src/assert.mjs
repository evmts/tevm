// Browser stand-in for the part of node:assert/strict that documentation uses.
// Each check reports its source line and the value it observed before it passes or throws.
let report = () => {}
export const onCheck = (listener) => {
	report = listener
}

class AssertionError extends Error {
	constructor(message, actual, expected, operator) {
		super(message)
		Object.assign(this, { name: 'AssertionError', code: 'ERR_ASSERTION', actual, expected, operator })
	}
}

/** Render a value the way a reader would type it. */
export const show = (value, depth = 0, seen = new Set()) => {
	if (typeof value === 'bigint') return `${value}n`
	if (typeof value === 'string') return JSON.stringify(value)
	if (typeof value === 'function') return `[Function ${value.name || 'anonymous'}]`
	if (value === null || typeof value !== 'object') return String(value)
	if (value instanceof Error) return `${value.name}: ${value.message}`
	if (seen.has(value)) return '[Circular]'
	if (depth > 3) return Array.isArray(value) ? '[…]' : '{…}'
	const next = new Set(seen).add(value)
	if (Array.isArray(value)) return `[${value.map((item) => show(item, depth + 1, next)).join(', ')}]`
	const body = Object.entries(value).map(([key, item]) => `${key}: ${show(item, depth + 1, next)}`)
	return body.length ? `{ ${body.join(', ')} }` : '{}'
}

const equalDeep = (a, b) => {
	if (Object.is(a, b)) return true
	if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
	if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
	if (a instanceof Date || a instanceof Map || a instanceof Set || a instanceof RegExp)
		throw new Error('The documentation runner compares plain objects, arrays and typed arrays only')
	const keys = Object.keys(a)
	return (
		keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && equalDeep(a[key], b[key]))
	)
}

/** Line of the innermost frame inside the sample's blob module (V8, SpiderMonkey and JSC stack formats). */
export const sampleLine = (stack = '') => Number(/blob:[^\s)]*?:(\d+):\d+/.exec(stack)?.[1]) || undefined

const check = (ok, operator, actual, expected, message) => {
	report({ ok, line: sampleLine(new Error().stack), operator, actual: show(actual), expected: show(expected) })
	if (ok) return
	if (message instanceof Error) throw message
	const detail = operator === 'ok' ? `${show(actual)} is not truthy` : `got ${show(actual)}, expected ${show(expected)}`
	throw new AssertionError(message ?? detail, actual, expected, operator)
}

export const ok = (value, message) => check(Boolean(value), 'ok', value, true, message)
export const equal = (a, b, message) => check(Object.is(a, b), 'strictEqual', a, b, message)
export const notEqual = (a, b, message) => check(!Object.is(a, b), 'notStrictEqual', a, b, message)
export const deepEqual = (a, b, message) => check(equalDeep(a, b), 'deepStrictEqual', a, b, message)
export const strictEqual = equal
export const deepStrictEqual = deepEqual
export const notStrictEqual = notEqual
export default Object.assign((value, message) => ok(value, message), {
	ok,
	equal,
	notEqual,
	deepEqual,
	strictEqual,
	deepStrictEqual,
	notStrictEqual,
	AssertionError,
})
