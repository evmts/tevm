// Ideally we get this from viem
import { BaseError } from '../ethereum/BaseError.js'
import { ResourceNotFoundError } from '../ethereum/ResourceNotFoundError.js'

/**
 * Parameters for constructing a ForkError.
 * @typedef {Object} ForkErrorParameters
 * @property {string} [docsBaseUrl]
 * @property {string} [docsPath]
 * @property {string} [docsSlug]
 * @property {string[]} [metaMessages]
 * @property {BaseError|Error|{code?: number | string, message?: string}|unknown} [cause] - The cause of the error.
 * @property {string} [details]
 * @property {object} [meta]
 */

/**
 * Parses a JSON-RPC integer error code from a cause object, falling back to `ResourceNotFoundError.code`
 * when the cause has a non-numeric code such as Node.js `'ECONNREFUSED'` or `'ETIMEDOUT'`.
 * @param {unknown} cause
 * @returns {number}
 */
const resolveForkCode = (cause) => {
	if (cause && typeof cause === 'object' && 'code' in cause) {
		const raw = /** @type {{code?: unknown}} */ (cause).code
		const parsed =
			typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number.NaN
		if (Number.isSafeInteger(parsed)) return parsed
	}
	return ResourceNotFoundError.code
}

/**
 * Normalizes a fork cause into an `Error` instance when supplied as a plain object or primitive.
 * @param {unknown} rawCause
 * @param {number} code
 * @returns {Error | undefined}
 */
const normalizeForkCause = (rawCause, code) => {
	if (rawCause === undefined || rawCause === null) return undefined
	if (rawCause instanceof Error) return rawCause
	if (typeof rawCause === 'object') {
		const msg = 'message' in rawCause && typeof rawCause.message === 'string' ? rawCause.message : String(rawCause)
		return Object.assign(new Error(msg), { code })
	}
	return Object.assign(new Error(String(rawCause)), { code })
}

/**
 * Represents an error thrown when attempting to fetch a resource from a Forked transport.
 * If the underlying JSON-RPC call has an integer error code, that error code is proxied to the ForkError.
 *
 * @example
 * ```javascript
 * import { ForkError } from '@tevm/errors'
 * import { createMemoryClient } from '@tevm/memory-client'
 *
 * const client = createMemoryClient({
 *   fork: {
 *     url: 'https://mainnet.example.com'
 *   }
 * })
 *
 * try {
 *   await client.getBalance({ address: '0x0000000000000000000000000000000000000000' })
 * } catch (error) {
 *   if (error instanceof ForkError) {
 *     console.error('Fork error:', error.message)
 *     console.log('Error code:', error.code)
 *     console.log('Documentation:', error.docsPath)
 *   }
 * }
 * ```
 *
 * @extends {BaseError}
 */
export class ForkError extends BaseError {
	/**
	 * Constructs a ForkError.
	 *
	 * @param {string} message - Human-readable error message.
	 * @param {ForkErrorParameters} [args] - Additional parameters for the error.
	 */
	constructor(message, args = {}) {
		const code = resolveForkCode(args.cause)
		const cause = normalizeForkCause(args.cause, code)

		super(
			[message, cause?.message].filter(Boolean).join('\n'),
			{
				...args,
				...(cause !== undefined ? { cause } : {}),
				docsBaseUrl: args.docsBaseUrl ?? 'https://tevm.sh',
				docsPath: args.docsPath ?? '/reference/tevm/errors/classes/forkerror/',
			},
			'ForkError',
			code,
		)

		this.name = 'ForkError'
		this._tag = 'ForkError'
	}
}
