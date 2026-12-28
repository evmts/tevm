/**
 * Copy an observer's parsed JSON without recursion. Engines can parse deeper trees than either
 * structuredClone or JSON.stringify accepts. Preserve numeric values and own "__proto__" keys.
 * @param {object} root
 * @returns {object}
 */
const copyTree = (root) => {
	/** @type {Map<object, object>} */
	const copies = new Map()
	/** @param {object} original */
	const allocate = (original) => {
		const copy = Array.isArray(original) ? [] : {}
		copies.set(original, copy)
		return copy
	}
	const result = allocate(root)
	// Map iteration visits entries added during traversal, so the map doubles as a work queue.
	for (const [original, copy] of copies) {
		for (const [key, child] of Object.entries(original)) {
			const value = child !== null && typeof child === 'object' ? (copies.get(child) ?? allocate(child)) : child
			Object.defineProperty(copy, key, { value, enumerable: true, writable: true, configurable: true })
		}
	}
	return result
}

/**
 * Isolate a JSON-RPC value from the caller and other observers.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export const cloneValue = (value) => {
	if (value === null || typeof value !== 'object') return value
	try {
		return structuredClone(value)
	} catch {
		return /** @type {T} */ (copyTree(value))
	}
}
