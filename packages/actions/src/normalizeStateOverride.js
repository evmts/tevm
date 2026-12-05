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
 * Validate an EVM storage word and pad it to 32 bytes.
 * @param {import('@tevm/node').JsonValue} value
 * @returns {import('viem').Hex}
 */
function storageWord(value) {
	if (typeof value !== 'string' || !/^0x[\da-fA-F]{0,64}$/.test(value)) throw new TypeError('Invalid storage word')
	return pad(/** @type {import('viem').Hex} */ (value))
}

/**
 * Validate state overrides and normalize storage words for both simulation paths.
 * @param {Record<string, import('@tevm/node').JsonValue>} overrides
 * @returns {Record<string, AccountOverride>}
 */
export function normalizeStateOverride(overrides) {
	return Object.fromEntries(
		entries(overrides, 'a stateOverride object').map(([address, value]) => {
			if (!/^0x[\da-fA-F]{40}$/.test(address)) throw new TypeError(`Invalid override address ${address}`)
			const account = Object.fromEntries(
				entries(value, `an account object for ${address}`).map(([key, field]) => {
					switch (key) {
						case 'state':
						case 'stateDiff':
							return [
								key,
								Object.fromEntries(
									entries(field, `a ${key} object`).map(([slot, word]) => [storageWord(slot), storageWord(word)]),
								),
							]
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
			return [address, account]
		}),
	)
}
