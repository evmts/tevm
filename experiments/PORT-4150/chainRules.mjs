import { decodeFingerprint, FEATURES, PROBE } from './probe.mjs'

/** @typedef {(request: { method: string, params?: any[] }) => Promise<any>} Request */

const HARDFORKS = ['frontier', ...new Set(FEATURES.map(({ fork }) => fork))]

/** Pairs of hardforks the probe cannot tell apart, because they differ outside the probed rules. */
const INDISTINGUISHABLE = /** @type {Readonly<Record<string, readonly string[]>>} */ ({
	petersburg: ['constantinople'],
	london: ['paris'],
	amsterdam: ['bogota'],
})

/** @param {string} hardfork @returns {import('./probe.mjs').Fingerprint} */
export const expectedFingerprint = (hardfork) => {
	const rank = HARDFORKS.indexOf(hardfork)
	return Object.fromEntries(FEATURES.map(({ name, fork }) => [name, HARDFORKS.indexOf(fork) <= rank]))
}

/** Feature names on which two fingerprints disagree. @param {import('./probe.mjs').Fingerprint} a @param {import('./probe.mjs').Fingerprint} b */
export const diffFingerprints = (a, b) => FEATURES.map(({ name }) => name).filter((name) => a[name] !== b[name])

/**
 * Nearest hardfork to a fingerprint, by number of differing rules (ties resolve to the older fork).
 * @param {import('./probe.mjs').Fingerprint} fingerprint
 */
export const matchHardfork = (fingerprint) => {
	const ranked = HARDFORKS.map((hardfork) => ({
		hardfork,
		divergent: diffFingerprints(fingerprint, expectedFingerprint(hardfork)),
	})).sort((a, b) => a.divergent.length - b.divergent.length)
	const best = /** @type {(typeof ranked)[number]} */ (ranked[0])
	return { ...best, indistinguishable: INDISTINGUISHABLE[best.hardfork] ?? [] }
}

/**
 * Observe a chain's execution rules with one read-only `eth_call`.
 * @param {Request} request
 * @param {number | 'latest'} [block]
 */
export const readFingerprint = async (request, block = 'latest') =>
	decodeFingerprint(
		await request({
			method: 'eth_call',
			params: [{ data: PROBE, gas: '0x989680' }, block === 'latest' ? block : `0x${block.toString(16)}`],
		}),
	)

/**
 * JSON-RPC over HTTP that fails closed on HTTP errors, RPC errors and timeouts.
 * @param {string} url @param {number} [timeout] @returns {Request}
 */
export const httpRequest =
	(url, timeout = 10_000) =>
	async ({ method, params = [] }) => {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
			signal: AbortSignal.timeout(timeout),
		})
		if (!response.ok) throw new Error(`${method} failed with HTTP ${response.status}`)
		const { error, result } = await response.json()
		if (error) throw new Error(`${method} failed: ${error.message}`)
		return result
	}

/**
 * Fork a chain knowing only its URL: discover its ID and rules, configure the engine from them, then
 * run the same probe locally and report every rule on which the engine differs from the upstream.
 * The local probe runs on an unforked twin with the same rules: on the fork itself each address the
 * probe touches would cost an upstream round trip.
 * @template {{ request: Request, close: () => Promise<void> }} Engine
 * @param {(options: any) => Engine} createEngine `createZevmEngine` from `@tevm/node`.
 * @param {{ url: string, blockNumber?: number, strict?: boolean, timeout?: number }} options
 * `strict` rejects an engine whose rules differ from the upstream.
 */
export const forkChain = async (createEngine, { url, blockNumber, strict = false, timeout }) => {
	const upstream = httpRequest(url, timeout)
	const [chainId, remote] = await Promise.all([
		upstream({ method: 'eth_chainId' }).then(Number),
		readFingerprint(upstream, blockNumber),
	])
	const { hardfork, indistinguishable } = matchHardfork(remote)
	const twin = createEngine({ chainId, hardfork })
	const divergent = diffFingerprints(remote, await readFingerprint(twin.request).finally(() => twin.close()))
	if (strict && divergent.length > 0)
		throw new Error(`the engine does not reproduce upstream rules: ${divergent.join(', ')}`)
	const engine = createEngine({
		chainId,
		hardfork,
		fork: { url, ...(blockNumber === undefined ? {} : { blockNumber }) },
	})
	return { engine, chainId, hardfork, indistinguishable, divergent }
}
