/**
 * Copy a JSON-RPC value for an observer so listener mutations never leak to the caller or other
 * observers. Falls back to JSON round-trip when `structuredClone` is missing or rejects the value.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export const cloneValue = (value) => {
	try {
		return structuredClone(value)
	} catch {
		return JSON.parse(JSON.stringify(value))
	}
}
