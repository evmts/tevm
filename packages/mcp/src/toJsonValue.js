/**
 * Recursive conversion helper that tracks active ancestors to prevent stack overflow on cyclic objects.
 *
 * @param {unknown} value
 * @param {WeakSet<object>} seen
 * @returns {unknown}
 */
const convert = (value, seen) => {
	if (typeof value === 'bigint') return value.toString()
	if (typeof value === 'number') return Number.isFinite(value) ? value : null
	if (value === null || typeof value !== 'object') return value
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
	if (value instanceof Uint8Array) return `0x${Buffer.from(value).toString('hex')}`
	if (seen.has(value)) return '[Circular]'
	seen.add(value)
	try {
		if (value instanceof Set) return Array.from(value, (item) => convert(item, seen))
		if (value instanceof Map) {
			return Object.fromEntries(Array.from(value, ([key, item]) => [String(key), convert(item, seen)]))
		}
		if (value instanceof Error) {
			return {
				name: value.name,
				message: value.message,
				...(value.cause !== undefined ? { cause: convert(value.cause, seen) } : {}),
			}
		}
		if (Array.isArray(value)) return value.map((item) => convert(item, seen))
		/** @type {Record<string, unknown>} */
		const out = {}
		for (const [key, item] of Object.entries(value)) {
			if (item !== undefined) out[key] = convert(item, seen)
		}
		return out
	} finally {
		seen.delete(value)
	}
}

/**
 * Converts Tevm and viem values into JSON-safe data without losing integer precision.
 *
 * @param {unknown} value - Any value returned by Tevm, viem, or solc.
 * @returns {unknown} A JSON-safe value.
 *
 * @example
 * ```js
 * import { toJsonValue } from '@tevm/mcp'
 *
 * console.log(toJsonValue({ gasUsed: 21000n }))
 * // { gasUsed: "21000" }
 * ```
 */
export const toJsonValue = (value) => convert(value, new WeakSet())
