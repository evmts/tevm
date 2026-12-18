import { BaseError } from '../ethereum/BaseError.js'

/**
 * Parameters for constructing a NoForkTransportSetError.
 * @typedef {Object} NoForkTransportSetErrorParameters
 * @property {string} [docsBaseUrl]
 * @property {string} [docsPath]
 * @property {string} [docsSlug]
 * @property {string[]} [metaMessages]
 * @property {import('../ethereum/BaseError.js').BaseError|Error} [cause]
 * @property {string} [details]
 * @property {object} [meta]
 */

/**
 * Error representing that the tevm client attempted to fetch a resource from a forked transport
 * when no transport was configured.
 *
 * @example
 * ```javascript
 * import { NoForkTransportSetError } from '@tevm/errors'
 * import { createMemoryClient } from '@tevm/memory-client'
 *
 * const client = createMemoryClient()
 * try {
 *   await client.getBalance({ address: '0x0000000000000000000000000000000000000000' })
 * } catch (error) {
 *   if (error instanceof NoForkTransportSetError) {
 *     console.error('No fork transport set:', error.message)
 *     console.log('Documentation:', error.docsPath)
 *   }
 * }
 * ```
 *
 * @extends {BaseError}
 */
export class NoForkTransportSetError extends BaseError {
	/**
	 * The JSON-RPC error code for NoForkTransportSetError.
	 * @type {number}
	 */
	static code = -32603

	/**
	 * Constructs a NoForkTransportSetError.
	 *
	 * @param {string} message - Human-readable error message.
	 * @param {NoForkTransportSetErrorParameters} [args] - Additional parameters for the error.
	 */
	constructor(message, args = {}) {
		super(
			message,
			{
				...args,
				docsBaseUrl: args.docsBaseUrl ?? 'https://tevm.sh',
				docsPath: args.docsPath ?? '/reference/tevm/errors/classes/noforktransportseterror/',
			},
			'NoForkTransportSetError',
			NoForkTransportSetError.code,
		)

		this.name = 'NoForkTransportSetError'
		this._tag = 'NoForkTransportSetError'
	}
}
