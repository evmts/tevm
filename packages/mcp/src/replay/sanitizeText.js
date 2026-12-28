/**
 * Makes attacker-controlled on-chain text safe to show: control, bidirectional and zero-width characters become `�`,
 * whitespace collapses to single spaces, and long text is cut.
 *
 * @param {string} text - Text decoded from revert data or an ABI.
 * @param {number} [limit] - Maximum number of characters kept.
 * @returns {string} One printable line.
 *
 * @example
 * ```js
 * import { sanitizeText } from './sanitizeText.js'
 *
 * sanitizeText('not\nowner') // 'not owner'
 * ```
 */
export const sanitizeText = (text, limit = 256) => {
	const line = text
		.replace(/\s+/gu, ' ')
		.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, '\uFFFD')
		.trim()
	const characters = [...line]
	return characters.length > limit ? `${characters.slice(0, limit).join('')}… (${characters.length} characters)` : line
}
