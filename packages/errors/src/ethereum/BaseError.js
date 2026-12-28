import manifest from '../../package.json' with { type: 'json' }

// Originally adapted from viem.
/**
 * @typedef {Object} BaseErrorParameters
 * @property {string} [docsBaseUrl]
 * @property {string} [docsPath]
 * @property {string} [docsSlug]
 * @property {string[]} [metaMessages]
 * @property {BaseError|Error|unknown} [cause]
 * @property {string} [details]
 * @property {object} [meta]
 */

/**
 * @typedef {Object} BaseErrorType
 * @property {string} _tag - Internal tag for the error.
 * @property {string} details - Details of the error.
 * @property {string} shortMessage - Short message describing the error.
 * @property {string} version - The version of the library.
 * @property {Function} walk - Function to walk through the error chain.
 */

/**
 * Resolves the diagnostic detail string from explicit `args.details` or `args.cause`.
 * @param {BaseErrorParameters} args
 * @returns {string}
 */
function resolveErrorDetails(args) {
	if (args.details !== undefined) return args.details
	const { cause } = args
	if (cause === null || cause === undefined) return ''
	if (cause instanceof BaseError) return cause.details ?? cause.shortMessage
	if (typeof cause === 'string') return cause
	if (typeof cause !== 'object') return String(cause)
	if (cause instanceof Error && !cause.message && 'errorType' in cause && cause.errorType) {
		return /** @type {string} */ (cause.errorType)
	}
	if ('message' in cause) return /** @type {string} */ (cause.message)
	try {
		return JSON.stringify(cause, (_key, value) => (typeof value === 'bigint' ? value.toString() : value))
	} catch {
		return 'Unable to parse error details'
	}
}

/**
 * Keep the base and fragment with their docs path without adding fields to serialized errors.
 * @type {WeakMap<BaseError, { base: string, fragment: string }>}
 */
const docsOrigins = new WeakMap()

/**
 * Formats the multi-line diagnostic message for a `BaseError`.
 * @param {string} shortMessage
 * @param {BaseErrorParameters} args
 * @param {string | undefined} docsLink
 * @param {string} details
 * @param {string} version
 * @returns {string}
 */
function formatErrorMessage(shortMessage, args, docsLink, details, version) {
	let message = `${shortMessage || 'An error occurred.'}\n`
	if (args.metaMessages) {
		for (let i = 0; i < args.metaMessages.length; i++) {
			message += `\n${args.metaMessages[i]}`
		}
		message += '\n'
	}
	if (docsLink) message += `\nDocs: ${docsLink}`
	if (details) {
		message += `\nDetails: ${details}`
	}
	return `${message}\nVersion: ${version}`
}

/**
 * Base class for custom errors in TEVM.
 * This class is abstract and should be extended by other error classes.
 * @abstract
 * @extends {Error}
 * @implements {BaseErrorType}
 */
export class BaseError extends Error {
	/**
	 * @param {string} shortMessage - A short, human-readable summary of the error.
	 * @param {BaseErrorParameters | undefined} args - Additional parameters for the error.
	 * @param {string} _tag - Internal tag for the error.
	 * @param {number} [code] - Error code analogous to the code in JSON RPC error.
	 */
	constructor(shortMessage, args = {}, _tag, code = 0) {
		if (new.target === BaseError) {
			throw new TypeError('Cannot construct BaseError instances directly')
		}
		super()

		const details = resolveErrorDetails(args)
		const docsCause = args.cause instanceof BaseError && args.cause.docsPath ? args.cause : undefined
		const docsPath = docsCause?.docsPath ?? args.docsPath
		const docsOrigin = (docsCause && docsOrigins.get(docsCause)) ?? {
			base: args.docsBaseUrl ?? 'https://tevm.sh',
			fragment: args.docsSlug ? `#${args.docsSlug}` : '',
		}
		docsOrigins.set(this, docsOrigin)
		const docsLink = docsPath ? `${docsOrigin.base}${docsPath}${docsOrigin.fragment}` : undefined
		/** @type {string} */
		this._tag = _tag
		/** @type {string} */
		this.name = _tag
		if (details) {
			/** @type {string} */
			this.details = details
		}
		/** @type {string|undefined} */
		this.docsPath = docsPath
		/** @type {string[]|undefined} */
		this.metaMessages = args.metaMessages
		if (args.meta !== undefined) {
			/** @type {object|undefined} */
			this.meta = args.meta
		}
		/** @type {string} */
		this.shortMessage = shortMessage
		/** @type {string} */
		this.version = manifest.version
		/** @type {number} */
		this.code = code
		if (args.cause !== undefined && args.cause !== null) {
			/** @type {unknown} */
			this.cause = args.cause
		}
		/** @type {string} */
		this.message = formatErrorMessage(shortMessage, args, docsLink, details, this.version)
	}

	/**
	 * Return the enumerable error fields as JSON diagnostics. Bigints use decimal strings
	 * and references back to an ancestor use `[Circular]`. Live causes and data retain their types.
	 * @returns {Record<string, unknown>} A serializable snapshot including subclass fields.
	 */
	toJSON() {
		const ancestors = new WeakSet([this])
		const fields = Object.fromEntries(
			Object.entries(this).map(([key, value]) => [key, snapshot(value, ancestors, key)]),
		)
		if ('cause' in this && !Object.hasOwn(fields, 'cause') && this.cause !== undefined) {
			fields['cause'] = snapshot(this.cause, ancestors, 'cause')
		}
		return fields
	}

	/**
	 * Walks through the error chain.
	 * @param {Function} [fn] - A function to execute on each error in the chain.
	 * @returns {Error|unknown} The first match, or null if none matches. Without a predicate, returns the terminal or first repeated cause.
	 */
	walk(fn) {
		return walk(this, fn)
	}
}

/**
 * Helper function to walk through the error chain.
 * @param {unknown} err - The error to walk through.
 * @param {Function} [fn] - A function to execute on each error in the chain.
 * @returns {unknown} The first match, or null if none matches. Without a predicate, returns the terminal or first repeated cause.
 */
function walk(err, fn) {
	const visited = new Set()
	while (!visited.has(err)) {
		if (fn?.(err)) return err
		if (!err || typeof err !== 'object' || !('cause' in err)) break
		const next = err.cause
		if (next === undefined || next === null) break
		visited.add(err)
		err = next
	}
	return fn ? null : err
}

/** @param {unknown} value @param {WeakSet<object>} ancestors @param {string} key @returns {unknown} */
function snapshot(value, ancestors, key) {
	if (typeof value === 'bigint') return value.toString()
	if (value === null || typeof value !== 'object') return value
	if (ancestors.has(value)) return '[Circular]'
	if (value instanceof Number || value instanceof String || value instanceof Boolean) return value.valueOf()
	if (value instanceof BigInt) return value.toString()
	ancestors.add(value)
	try {
		if ('toJSON' in value && typeof value.toJSON === 'function' && value.toJSON !== BaseError.prototype.toJSON) {
			const json = value.toJSON(key)
			if (json !== value) return snapshot(json, ancestors, key)
		}
		if (Array.isArray(value)) return value.map((item, index) => snapshot(item, ancestors, String(index)))
		const fields = Object.fromEntries(
			Object.entries(value).map(([entryKey, item]) => [entryKey, snapshot(item, ancestors, entryKey)]),
		)
		if (value instanceof Error) {
			fields['name'] = value.name
			fields['message'] = value.message
			if ('cause' in value && !Object.hasOwn(fields, 'cause')) {
				fields['cause'] = snapshot(value.cause, ancestors, 'cause')
			}
			if (value instanceof AggregateError && !Object.hasOwn(fields, 'errors')) {
				fields['errors'] = snapshot(value.errors, ancestors, 'errors')
			}
		}
		return fields
	} finally {
		ancestors.delete(value)
	}
}
