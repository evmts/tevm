import { isIP } from 'node:net'

const METADATA_HOSTS = new Set([
	'169.254.169.254',
	'169.254.170.2',
	'fd00:ec2::254',
	'metadata.google.internal',
	'metadata.goog',
])

/**
 * Extracts a dotted-quad IPv4 address from IPv4-mapped (`::ffff:...`) or NAT64 (`64:ff9b::...`) IPv6 literals.
 * WHATWG `URL` normalizes `::ffff:127.0.0.1` to `::ffff:7f00:1`, so both dotted and hex forms must be decoded.
 *
 * @param {string} bare - Lowercase bracket-stripped IPv6 host.
 * @returns {string | undefined} Decoded IPv4 literal if mapped, otherwise undefined.
 */
const decodeMappedIpv4 = (bare) => {
	if (bare === '64:ff9b::') return '0.0.0.0'
	const dotted = /^(?:::ffff:|64:ff9b::)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(bare)
	if (dotted?.[1] && isIP(dotted[1]) === 4) return dotted[1]
	const nat64Short = /^64:ff9b::([0-9a-f]{1,4})$/.exec(bare)
	if (nat64Short?.[1]) {
		const lo = Number.parseInt(nat64Short[1], 16)
		return `0.0.${(lo >> 8) & 0xff}.${lo & 0xff}`
	}
	const hexPair = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(bare)
	if (!hexPair?.[1] || !hexPair[2]) return undefined
	const hi = Number.parseInt(hexPair[1], 16)
	const lo = Number.parseInt(hexPair[2], 16)
	return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
}

/**
 * Reports whether an IPv4 dotted-quad targets unspecified, loopback, private, CGNAT, or link-local ranges.
 *
 * @param {string} ipv4 - Validated IPv4 dotted-quad literal.
 * @returns {boolean} True for non-public IPv4 addresses.
 */
const isPrivateIpv4 = (ipv4) => {
	const [a = 0, b = 0] = ipv4.split('.').map(Number)
	return (
		a === 0 ||
		a === 10 ||
		(a === 100 && b >= 64 && b <= 127) ||
		a === 127 ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168)
	)
}

/**
 * Reports whether a normalized hostname or IP address targets loopback, link-local, or private ranges.
 *
 * @param {string} host - Bare hostname or IP literal.
 * @returns {boolean} True for loopback/private hosts.
 */
const isPrivateHost = (host) => {
	const bare = host
		.replace(/^\[|\]$/g, '')
		.replace(/\.+$/, '')
		.toLowerCase()
	if (bare === 'localhost' || bare.endsWith('.localhost') || bare === '::1' || bare === '::') return true
	if (isIP(bare) === 4) return isPrivateIpv4(bare)
	if (isIP(bare) === 6) {
		const mapped = decodeMappedIpv4(bare)
		if (mapped !== undefined) return isPrivateIpv4(mapped)
		return /^(?:fc|fd|fe[89ab])/.test(bare)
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
	const normalizedHost = hostname.replace(/\.+$/, '')
	if (policy.allowedForkHosts) {
		if (!policy.allowedForkHosts.has(hostname) && !policy.allowedForkHosts.has(normalizedHost)) {
			throw new Error(`Fork host "${hostname}" is not in allowedForkHosts`)
		}
		return
	}
	const mappedIpv4 = isIP(normalizedHost) === 6 ? decodeMappedIpv4(normalizedHost) : undefined
	if (METADATA_HOSTS.has(normalizedHost) || (mappedIpv4 !== undefined && METADATA_HOSTS.has(mappedIpv4))) {
		throw new Error(`Fork host "${hostname}" is blocked (cloud metadata endpoint)`)
	}
	if (!policy.allowPrivateForkUrls && isPrivateHost(normalizedHost)) {
		throw new Error(`Fork host "${hostname}" is blocked because private/loopback fork URLs are disabled`)
	}
}
