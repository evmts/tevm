/**
 * @typedef {{type: string, name?: string, components?: ReadonlyArray<AbiParameter>}} AbiParameter
 */

/**
 * Converts one JSON argument into the value viem expects for an ABI parameter.
 * Integers may arrive as decimal or hex strings so they survive JSON without precision loss.
 *
 * @param {unknown} value - JSON argument supplied by the agent.
 * @param {AbiParameter} parameter - ABI parameter describing the expected type.
 * @returns {unknown} The coerced value.
 *
 * @example
 * ```js
 * import { coerceAbiValue } from './coerceAbiValue.js'
 *
 * coerceAbiValue('42', { type: 'uint256' }) // 42n
 * ```
 */
export const coerceAbiValue = (value, parameter) => {
	if (!parameter || typeof parameter.type !== 'string') throw new Error('ABI parameter is missing a valid type')
	if (parameter.type.endsWith(']') && Array.isArray(value)) {
		const elementType = parameter.type.replace(/\[[0-9]*\]$/, '')
		return value.map((item) => coerceAbiValue(item, { ...parameter, type: elementType }))
	}
	if (parameter.type === 'tuple' && parameter.components) {
		const components = parameter.components
		if (Array.isArray(value) && value.length === components.length) {
			return components.map((field, i) => coerceAbiValue(value[i], field))
		}
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			return components.map((field) => {
				if (!field.name || !Object.hasOwn(value, field.name)) throw new Error(`Missing tuple field: ${field.name}`)
				return coerceAbiValue(/** @type {Record<string, unknown>} */ (value)[field.name], field)
			})
		}
		throw new Error('Expected a tuple with all ABI components')
	}
	if (/^u?int[0-9]*$/.test(parameter.type)) {
		if (typeof value === 'string' && /^(?:-?[0-9]+|0x[0-9a-f]+)$/i.test(value)) return BigInt(value)
		if (typeof value !== 'bigint' && !Number.isSafeInteger(value)) throw new Error(`Invalid ${parameter.type} integer`)
	}
	if (parameter.type === 'string' && typeof value !== 'string') throw new Error('Expected a string')
	return value
}
