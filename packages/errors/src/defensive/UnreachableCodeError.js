import { InternalError } from '../ethereum/InternalErrorError.js'

/**
 * Safely formats an arbitrary unreachable value without throwing on `bigint` or cyclic references.
 * @param {unknown} value
 * @returns {string}
 */
const formatUnreachableValue = (value) => {
	try {
		const serialized = JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item))
		return serialized === undefined ? String(value) : serialized
	} catch {
		try {
			return String(value)
		} catch {
			// Null-prototype objects can lack both primitive conversion methods.
			return '[unformattable value]'
		}
	}
}

/**
 * Parameters for constructing a {@link UnreachableCodeError}.
 * @typedef {Object} UnreachableCodeErrorParameters
 * @property {string} [docsBaseUrl]
 * @property {string} [docsPath]
 * @property {string} [docsSlug]
 * @property {string[]} [metaMessages]
 * @property {InternalError|Error} [cause]
 * @property {string} [details]
 * @property {object} [meta]
 */

/**
 * Represents an error that occurs when unreachable code is executed.
 * This error always indicates a bug in the Tevm VM.
 *
 * @example
 * ```javascript
 * import { UnreachableCodeError } from '@tevm/errors'
 *
 * function assertUnreachable(x) {
 *   throw new UnreachableCodeError(x, 'Unreachable code executed')
 * }
 * ```
 *
 * @extends {InternalError}
 */
export class UnreachableCodeError extends InternalError {
	/**
	 * The value that should be unreachable.
	 * @type {unknown}
	 */
	value

	/**
	 * Constructs an UnreachableCodeError.
	 *
	 * @param {unknown} value - The value that should be unreachable.
	 * @param {string} [message] - Human-readable error message.
	 * @param {UnreachableCodeErrorParameters} [args] - Additional parameters for the error.
	 */
	constructor(value, message, args = {}) {
		const formatted = formatUnreachableValue(value)
		super(
			message || `Unreachable code executed with value: ${formatted}`,
			{
				...args,
				docsBaseUrl: args.docsBaseUrl ?? 'https://tevm.sh',
				docsPath: args.docsPath ?? '/reference/tevm/errors/classes/unreachablecodeerror/',
				details: args.details ?? `Unreachable value: ${formatted}`,
			},
			'UnreachableCodeError',
		)

		this.value = value
		this.name = 'UnreachableCodeError'
		this._tag = 'UnreachableCodeError'
	}
}
