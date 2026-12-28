/** @param {unknown} value @returns {unknown} */
const sortKeys = (value) => {
	if (Array.isArray(value)) return value.map(sortKeys)
	if (value === null || typeof value !== 'object') return value
	return Object.fromEntries(
		Object.entries(value)
			.filter(([, item]) => item !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([key, item]) => [key, sortKeys(item)]),
	)
}

/**
 * Hashes every field of a replay except `digest`. Key order and whitespace do not matter. The digest detects damage
 * and accidental edits. It is not a signature, because anyone can recompute it.
 *
 * @param {Record<string, unknown>} bundle - Replay bundle.
 * @returns {Promise<string>} `sha256:` followed by 64 hex digits.
 *
 * @example
 * ```js
 * import { replayDigest } from './replayDigest.js'
 *
 * await replayDigest({ format: 'tevm-replay' })
 * ```
 */
export const replayDigest = async (bundle) => {
	const { digest: _, ...content } = bundle
	const bytes = new TextEncoder().encode(JSON.stringify(sortKeys(content)))
	const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
	return `sha256:${Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}
