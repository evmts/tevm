import { isIP } from 'node:net'

const METADATA_HOSTS = new Set([
	'169.254.169.254',
	'169.254.170.2',
	'fd00:ec2::254',
	'metadata.google.internal',
	'metadata.goog',
])

/**
 * Reports whether a normalized hostname or IP address targets loopback, link-local, or private ranges.
 *
 * @param {string} host - Bare hostname or IP literal.
 * @returns {boolean} True for loopback/private hosts.
 */
const isPrivateHost = (host) => {
	const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1).toLowerCase() : host.toLowerCase()
	if (bare === 'localhost' || bare.endsWith('.localhost') || bare === '::1' || bare === '::') return true
	if (isIP(bare) === 4) {
		const [a = 0, b = 0] = bare.split('.').map(Number)
		return (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168)
		)
	}
	if (isIP(bare) === 6) {
		return /^(?:fc|fd|fe[89ab]|::ffff:127\.|::ffff:10\.|::ffff:169\.254\.|::ffff:192\.168\.|::ffff:172\.(?:1[6-9]|2\d|3[01])\.)/.test(
			bare,
		)
	}
	return false
}

/**
 * Validates a fork RPC URL against protocol, credential, cloud metadata, and host policies before network I/O.
 *
 * @param {string} rawUrl - Fork RPC URL.
 * @param {{allowPrivateForkUrls: boolean, allowedForkHosts?: ReadonlySet<string>}} policy - Host policy.
 *
 * @example
 * ```js
 * import { validateForkUrl } from './validateForkUrl.js'
 *
 * validateForkUrl('https://eth.llamarpc.com', { allowPrivateForkUrls: false })
 * ```
 */
export const validateForkUrl = (rawUrl, policy) => {
	/** @type {URL} */
	let parsed
	try {
		parsed = new URL(rawUrl)
	} catch {
		throw new Error(`Invalid fork URL: ${rawUrl}`)
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new Error('Fork URL must use http or https')
	}
	if (parsed.username || parsed.password || parsed.hash) {
		throw new Error('Fork URL must not contain credentials or URL fragments')
	}
	const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
	if (policy.allowedForkHosts) {
		if (!policy.allowedForkHosts.has(hostname)) {
			throw new Error(`Fork host "${hostname}" is not in allowedForkHosts`)
		}
		return
	}
	if (METADATA_HOSTS.has(hostname)) {
		throw new Error(`Fork host "${hostname}" is blocked (cloud metadata endpoint)`)
	}
	if (!policy.allowPrivateForkUrls && isPrivateHost(hostname)) {
		throw new Error(`Fork host "${hostname}" is blocked because private/loopback fork URLs are disabled`)
	}
}
