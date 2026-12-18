import { BaseError } from '../ethereum/BaseError.js'

/**
 * Parameters for constructing a NoForkUrlSetError.
 * @typedef {Object} NoForkUrlSetErrorParameters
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
 * when no fork URL was configured.
 *
 * @example
 * ```javascript
 * import { NoForkUrlSetError } from '@tevm/errors'
 * import { createMemoryClient } from '@tevm/memory-client'
 *
 * const client = createMemoryClient()
 * try {
 *   await client.getBalance({ address: '0x0000000000000000000000000000000000000000' })
 * } catch (error) {
 *   if (error instanceof NoForkUrlSetError) {
 *     console.error('No fork url set:', error.message)
 *     console.log('Documentation:', error.docsPath)
 *   }
 * }
 * ```
 *
 * @extends {BaseError}
 */
export class NoForkUrlSetError extends BaseError {
	/**
	 * The JSON-RPC error code for NoForkUrlSetError.
	 * @type {number}
	 */
	static code = -32603

	/**
	 * Constructs a NoForkUrlSetError.
	 *
	 * @param {string} message - Human-readable error message.
	 * @param {NoForkUrlSetErrorParameters} [args] - Additional parameters for the error.
	 */
	constructor(message, args = {}) {
		super(
			message,
			{
				...args,
				docsBaseUrl: args.docsBaseUrl ?? 'https://tevm.sh',
				docsPath: args.docsPath ?? '/reference/tevm/errors/classes/noforkurlseterror/',
			},
			'NoForkUrlSetError',
			NoForkUrlSetError.code,
		)

		this.name = 'NoForkUrlSetError'
		this._tag = 'NoForkUrlSetError'
	}
}
