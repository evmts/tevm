import { pad } from 'viem'

/** @typedef {{balance?: string; nonce?: string; code?: string; state?: Record<string, string>; stateDiff?: Record<string, string>}} AccountOverride */

/**
 * Read entries from a JSON object.
 * @param {import('@tevm/node').JsonValue} value
 * @param {string} label
 */
function entries(value, label) {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`Expected ${label}`)
	return Object.entries(value)
}

/**
 * Validate a non-empty EVM storage word and pad it to 32 lowercase bytes.
 * @param {import('@tevm/node').JsonValue} value
 * @returns {import('viem').Hex}
 */
function storageWord(value) {
	if (typeof value !== 'string' || !/^0x[\da-fA-F]{1,64}$/.test(value)) throw new TypeError('Invalid storage word')
	return /** @type {import('viem').Hex} */ (pad(/** @type {import('viem').Hex} */ (value)).toLowerCase())
}

/**
 * Normalize a storage map while rejecting duplicate slots that differ only by casing or padding.
 * @param {import('@tevm/node').JsonValue} field
 * @param {string} key
 * @returns {Record<string, string>}
 */
function normalizeStorageMap(field, key) {
	/** @type {Record<string, string>} */
	const normalized = {}
	for (const [slot, word] of entries(field, `a ${key} object`)) {
		const canonicalSlot = storageWord(slot)
		if (Object.hasOwn(normalized, canonicalSlot)) throw new TypeError(`Duplicate storage slot ${canonicalSlot}`)
		normalized[canonicalSlot] = storageWord(word)
	}
	return normalized
}

/**
 * Validate state overrides and normalize storage words for both simulation paths.
 * @param {Record<string, import('@tevm/node').JsonValue>} overrides
 * @returns {Record<string, AccountOverride>}
 */
export function normalizeStateOverride(overrides) {
	/** @type {Record<string, AccountOverride>} */
	const result = {}
	const seenAddresses = new Set()
	for (const [address, value] of entries(overrides, 'a stateOverride object')) {
		if (!/^0x[\da-fA-F]{40}$/.test(address)) throw new TypeError(`Invalid override address ${address}`)
		const lower = address.toLowerCase()
		if (seenAddresses.has(lower)) throw new TypeError(`Duplicate override address ${address}`)
		seenAddresses.add(lower)
		const account = Object.fromEntries(
			entries(value, `an account object for ${address}`).map(([key, field]) => {
				switch (key) {
					case 'state':
					case 'stateDiff':
						return [key, normalizeStorageMap(field, key)]
					case 'balance':
					case 'nonce':
						if (
							typeof field === 'string' &&
							/^0x(?:0|[1-9a-fA-F][\da-fA-F]*)$/.test(field) &&
							field.length <= (key === 'nonce' ? 18 : 66)
						)
							return [key, field]
						break
					case 'code':
						if (typeof field === 'string' && /^0x(?:[\da-fA-F]{2})*$/.test(field)) return [key, field]
						break
				}
				throw new TypeError(`Invalid override field ${key} on ${address}`)
			}),
		)
		if ('state' in account && 'stateDiff' in account) throw new TypeError('Choose state or stateDiff')
		result[address] = account
	}
	return result
}
