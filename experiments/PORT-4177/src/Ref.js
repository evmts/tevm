/** A value that will exist on the server once an earlier step of the same flight has run. */
export class Ref {
	/**
	 * @param {unknown[]} expression
	 * @param {(value: any) => unknown} [decode] Applied in the client when the flight returns this value.
	 */
	constructor(expression, decode = (value) => value) {
		this.expression = expression
		this.decode = decode
	}

	/** @param {...(string | number)} path Property path inside a JSON result. */
	get(...path) {
		if (this.expression[0] !== 'ref') throw new TypeError('get() reads step results only')
		const [operation, index, base] = this.expression
		return new Ref([operation, index, [.../** @type {(string | number)[]} */ (base), ...path]])
	}

	/** @param {number} index Position of a 32-byte word in ABI-encoded return data. */
	word(index) {
		return new Ref(['at', this, index])
	}

	/** Convert an ABI word to a 20-byte address. */
	address() {
		return new Ref(['addr', this])
	}
}

/**
 * Convert client values to wire JSON: BigInts become quantities and refs become expressions.
 * @param {unknown} value
 * @returns {any}
 */
export function encodeValue(value) {
	if (typeof value === 'bigint') return `0x${value.toString(16)}`
	if (value instanceof Ref) return { $: value.expression.map(encodeValue) }
	if (Array.isArray(value)) return value.map(encodeValue)
	if (value === null || typeof value !== 'object') return value
	if (Object.hasOwn(value, '$')) throw new TypeError('Flight parameters cannot use the reserved key "$"')
	return Object.fromEntries(
		Object.entries(value)
			.filter(([, item]) => item !== undefined)
			.map(([key, item]) => [key, encodeValue(item)]),
	)
}
