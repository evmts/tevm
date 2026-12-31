/**
 * The part of `node:assert/strict` the docs use, for a browser. Every check is
 * reported to `onCheck`, so a passing sample shows the values it proved.
 */
export class AssertionError extends Error {
	constructor({ message, actual, expected, operator }) {
		super(message)
		this.name = 'AssertionError'
		this.code = 'ERR_ASSERTION'
		Object.assign(this, { actual, expected, operator })
	}
}

/** Printable form of a value; bigints keep their `n` suffix. */
export const show = (value) => {
	if (typeof value === 'bigint') return `${value}n`
	if (typeof value === 'string') return JSON.stringify(value)
	if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`
	if (value instanceof Error) return `${value.name}: ${value.message}`
	if (value === null || typeof value !== 'object') return String(value)
	const seen = new WeakSet()
	const json = JSON.stringify(value, (_key, entry) => {
		if (typeof entry === 'bigint') return `${entry}n`
		if (typeof entry === 'function') return `[function ${entry.name || 'anonymous'}]`
		if (entry !== null && typeof entry === 'object') {
			if (seen.has(entry)) return '[seen]'
			seen.add(entry)
		}
		return entry
	})
	return json ?? String(value)
}

const deepEqual = (a, b) => {
	if (Object.is(a, b)) return true
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
	if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
	if (a instanceof Date) return Object.is(a.getTime(), b.getTime())
	if (a instanceof Map || a instanceof Set) return a.size === b.size && deepEqual([...a], [...b])
	const keys = Object.keys(a)
	if (keys.length !== Object.keys(b).length) return false
	return keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]))
}

/** @param {(check: { ok: boolean, operator: string, actual: string, expected?: string }) => void} onCheck */
export const createAssert = (onCheck = () => {}) => {
	const check = (ok, operator, actual, expected, message, unary = false) => {
		onCheck({ ok, operator, actual: show(actual), ...(unary ? {} : { expected: show(expected) }) })
		if (ok) return
		if (message instanceof Error) throw message
		const text = message ?? (unary ? `${show(actual)} is not truthy` : `${operator}: ${show(actual)} vs ${show(expected)}`)
		throw new AssertionError({ message: text, actual, expected, operator })
	}
	const caught = async (work) => {
		try {
			await (typeof work === 'function' ? work() : work)
		} catch (error) {
			return { error }
		}
		return undefined
	}
	const matches = (error, expected) => {
		if (expected === undefined) return true
		if (expected instanceof RegExp) return expected.test(String(error))
		if (typeof expected === 'function')
			return expected.prototype !== undefined && error instanceof expected ? true : expected.call({}, error) === true
		return Object.entries(expected).every(([key, value]) =>
			value instanceof RegExp ? value.test(String(error?.[key])) : deepEqual(error?.[key], value),
		)
	}
	const assert = (value, message) => check(Boolean(value), 'ok', value, true, message, true)
	const equal = (a, b, message) => check(Object.is(a, b), 'equal', a, b, message)
	const notEqual = (a, b, message) => check(!Object.is(a, b), 'notEqual', a, b, message)
	const deep = (a, b, message) => check(deepEqual(a, b), 'deepEqual', a, b, message)
	const notDeep = (a, b, message) => check(!deepEqual(a, b), 'notDeepEqual', a, b, message)
	Object.assign(assert, {
		AssertionError,
		ok: assert,
		equal,
		strictEqual: equal,
		notEqual,
		notStrictEqual: notEqual,
		deepEqual: deep,
		deepStrictEqual: deep,
		notDeepEqual: notDeep,
		notDeepStrictEqual: notDeep,
		match: (text, pattern, message) => check(pattern.test(text), 'match', text, String(pattern), message),
		fail: (message = 'Failed') => check(false, 'fail', message, undefined, message, true),
		throws: (work, expected, message) => {
			let result
			try {
				work()
			} catch (error) {
				result = { error }
			}
			check(result !== undefined && matches(result.error, expected), 'throws', result?.error, expected, message, true)
		},
		rejects: async (work, expected, message) => {
			const result = await caught(work)
			check(result !== undefined && matches(result.error, expected), 'rejects', result?.error, expected, message, true)
		},
	})
	assert.strict = assert
	return assert
}
