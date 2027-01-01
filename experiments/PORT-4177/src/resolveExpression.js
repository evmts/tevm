/** Largest hex string one expression may produce, so `cat` cannot amplify results without limit. */
const MAX_HEX_LENGTH = 8 * 1024 * 1024
const MAX_DEPTH = 64
const HEX = /^0x[0-9a-fA-F]*$/

/**
 * @param {unknown} value
 * @param {string} operation
 * @returns {string} Hex digits without the prefix.
 */
const hexDigits = (value, operation) => {
	if (typeof value !== 'string' || !HEX.test(value)) throw new TypeError(`${operation} expects a hex string`)
	return value.slice(2)
}

/**
 * Read a path of own properties, so results never expose prototype members.
 * @param {unknown} value
 * @param {unknown} path
 */
const readPath = (value, path) => {
	if (!Array.isArray(path)) throw new TypeError('ref expects a path array')
	let current = value
	for (const key of path) {
		if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key))
			throw new TypeError(`Earlier result has no value at ${JSON.stringify(path)}`)
		current = /** @type {Record<string, unknown>} */ (current)[key]
	}
	return current
}

/**
 * @param {unknown[]} expression
 * @param {readonly unknown[]} results
 * @param {number} depth
 * @returns {unknown}
 */
const evaluate = ([operation, ...args], results, depth) => {
	if (operation === 'ref') {
		const [index, path] = args
		if (!Number.isInteger(index) || Number(index) < 0 || Number(index) >= results.length)
			throw new TypeError(`Step ${index} has not run yet`)
		return readPath(results[Number(index)], path)
	}
	const values = args.map((arg) => resolveExpression(arg, results, depth))
	if (operation === 'cat') {
		const joined = values.map((value) => hexDigits(value, 'cat')).join('')
		if (joined.length > MAX_HEX_LENGTH) throw new RangeError('cat result is too large')
		return `0x${joined}`
	}
	if (operation === 'word') {
		const digits = hexDigits(values[0], 'word')
		if (digits.length > 64) throw new RangeError('word expects at most 32 bytes')
		return `0x${digits.padStart(64, '0')}`
	}
	if (operation === 'at') {
		const start = Number(values[1]) * 64
		const digits = hexDigits(values[0], 'at').slice(start, start + 64)
		if (digits.length !== 64) throw new RangeError(`Result has no 32-byte word ${values[1]}`)
		return `0x${digits}`
	}
	if (operation === 'addr') {
		const digits = hexDigits(values[0], 'addr').padStart(64, '0')
		if (digits.length !== 64 || !/^0{24}/.test(digits)) throw new RangeError('addr expects an address word')
		return `0x${digits.slice(24)}`
	}
	throw new TypeError(`Unknown expression ${JSON.stringify(operation)}`)
}

/**
 * Replace every `{"$": [operation, ...args]}` node with its value computed from earlier results.
 * @param {unknown} value
 * @param {readonly unknown[]} results Results of the steps that have run.
 * @param {number} [depth]
 * @returns {unknown}
 */
export function resolveExpression(value, results, depth = 0) {
	if (depth > MAX_DEPTH) throw new RangeError('Expression is nested too deeply')
	if (value === null || typeof value !== 'object') return value
	if (Array.isArray(value)) return value.map((item) => resolveExpression(item, results, depth + 1))
	if (Object.hasOwn(value, '$')) {
		const expression = /** @type {{ $: unknown }} */ (value).$
		if (!Array.isArray(expression) || Object.keys(value).length !== 1) throw new TypeError('Malformed expression')
		return evaluate(expression, results, depth + 1)
	}
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => [key, resolveExpression(item, results, depth + 1)]),
	)
}
