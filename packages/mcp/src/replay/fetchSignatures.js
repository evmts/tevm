import { decodeErrorResult, decodeFunctionData, encodeErrorResult, parseAbiItem } from 'viem'

/** @typedef {Extract<import('viem').Abi[number], {type: 'error'}>} AbiError */
/** @typedef {Extract<import('viem').Abi[number], {type: 'function'}>} AbiFunction */

const ENDPOINT = 'https://api.4byte.sourcify.dev/signature-database/v1/lookup'

/** @param {import('viem').Hex} data */
const selectorOf = (data) => data.slice(0, 10).toLowerCase()

/**
 * Tells whether revert data is exactly what this error encodes to.
 * @param {AbiError} item @param {import('viem').Hex} data
 */
const fitsError = (item, data) => {
	if (item.inputs.length === 0) return data.length === 10
	const { args } = decodeErrorResult({ abi: [item], data })
	return encodeErrorResult({ abi: [item], errorName: item.name, args }) === data.toLowerCase()
}

/** @param {AbiFunction} item @param {import('viem').Hex} data */
const fitsCall = (item, data) => decodeFunctionData({ abi: [item], data }) !== undefined

/**
 * Looks up unknown errors and functions in Sourcify's public signature list. Anyone can add a name to the list, and
 * different names can share a selector. A name is used only when it is the single one that fits the data, and it must be
 * shown as less certain than a name from a verified contract.
 *
 * Only selectors are sent. Every failure returns no names, because an explanation without them is still correct.
 *
 * @param {{errors: ReadonlyArray<import('viem').Hex>, calls: ReadonlyArray<import('viem').Hex>}} unknown - Revert data and calldata without a known name.
 * @param {{signal?: AbortSignal, fetch?: typeof globalThis.fetch}} [options] - Deadline and transport.
 * @returns {Promise<Array<AbiError | AbiFunction>>} ABI items that fit.
 *
 * @example
 * ```js
 * import { fetchSignatures } from './fetchSignatures.js'
 *
 * const items = await fetchSignatures({ errors: ['0x203d82d8'], calls: [] })
 * ```
 */
export const fetchSignatures = async ({ errors, calls }, options = {}) => {
	const known = [...errors, ...calls].filter((data) => data.length >= 10)
	if (known.length === 0) return []
	try {
		const timeout = AbortSignal.timeout(5_000)
		const response = await (options.fetch ?? globalThis.fetch)(
			`${ENDPOINT}?filter=true&function=${[...new Set(known.map(selectorOf))].join()}`,
			{
				redirect: 'error',
				signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
			},
		)
		if (!response.ok) {
			await response.body?.cancel()
			return []
		}
		/** @type {{result?: {function?: Record<string, Array<{name: string, hasVerifiedContract?: boolean}> | null>}}} */
		const { result } = await response.json()
		/**
		 * @template {AbiError | AbiFunction} T
		 * @param {'error' | 'function'} kind
		 * @param {ReadonlyArray<import('viem').Hex>} values
		 * @param {(item: T, data: import('viem').Hex) => boolean} fits
		 */
		const pick = (kind, values, fits) =>
			values
				.filter((data) => data.length >= 10)
				.flatMap((data) => {
					const fitting = (result?.function?.[selectorOf(data)] ?? []).flatMap(({ name, hasVerifiedContract }) => {
						try {
							const item = /** @type {T} */ (/** @type {unknown} */ (parseAbiItem(`${kind} ${name}`)))
							return fits(item, data) ? [{ item, hasVerifiedContract }] : []
						} catch {
							return []
						}
					})
					const verified = fitting.filter((entry) => entry.hasVerifiedContract)
					const [only, ...others] = verified.length > 0 ? verified : fitting
					return only && others.length === 0 ? [only.item] : []
				})
		return [...pick('error', errors, fitsError), ...pick('function', calls, fitsCall)]
	} catch {
		return []
	}
}
