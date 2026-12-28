import { sanitizeText } from './sanitizeText.js'

const ENDPOINT = 'https://sourcify.dev/server/v2/contract'

/**
 * Loads a contract's verified ABI and name from Sourcify. Sourcify needs no key and matches bytecode, so its names are
 * stronger evidence than a 4-byte selector lookup. Every failure returns `undefined`, because an explanation without
 * names is still correct.
 *
 * @param {number} chainId - Chain ID.
 * @param {import('viem').Address} address - Contract that holds the code.
 * @param {{signal?: AbortSignal, fetch?: typeof globalThis.fetch}} [options] - Deadline and transport.
 * @returns {Promise<{abi: import('viem').Abi, name?: string} | undefined>} Verified ABI and contract name.
 *
 * @example
 * ```js
 * import { fetchVerifiedAbi } from './fetchVerifiedAbi.js'
 *
 * const verified = await fetchVerifiedAbi(1, '0xdAC17F958D2ee523a2206206994597C13D831ec7')
 * ```
 */
export const fetchVerifiedAbi = async (chainId, address, options = {}) => {
	try {
		const timeout = AbortSignal.timeout(5_000)
		const response = await (options.fetch ?? globalThis.fetch)(
			`${ENDPOINT}/${chainId}/${address}?fields=abi,compilation`,
			{
				redirect: 'error',
				signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
			},
		)
		if (!response.ok) {
			await response.body?.cancel()
			return undefined
		}
		const { abi, compilation } = /** @type {{abi?: unknown, compilation?: {name?: unknown}}} */ (await response.json())
		if (!Array.isArray(abi)) return undefined
		const name = compilation?.name
		return {
			abi: /** @type {import('viem').Abi} */ (abi),
			...(typeof name === 'string' ? { name: sanitizeText(name, 64) } : {}),
		}
	} catch {
		return undefined
	}
}
