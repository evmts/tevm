/**
 * Validate a non-negative integer server limit option (optionally allowing `Infinity`).
 * @internal
 * @param {string} name
 * @param {number | undefined} value
 * @param {number} fallback
 * @param {{ allowInfinity?: boolean; min?: number }} [options]
 * @returns {number}
 */
export const validateServerLimit = (name, value, fallback, { allowInfinity = false, min = 0 } = {}) => {
	const resolved = value === undefined ? fallback : value
	if (allowInfinity && resolved === Number.POSITIVE_INFINITY) return resolved
	if (typeof resolved !== 'number' || !Number.isInteger(resolved) || resolved < min) {
		const suffix = allowInfinity ? ' or Infinity' : ''
		throw new RangeError(`${name} must be an integer >= ${min}${suffix}`)
	}
	return resolved
}
