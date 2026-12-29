import { BaseError } from '@tevm/errors/base'

/**
 * A native JSON-RPC failure, retaining the exact numeric code and optional error data.
 * @example
 * import { NativeRpcError } from '@tevm/node'
 * const error = new NativeRpcError({ code: -32601, message: 'Method not found' })
 */
export class NativeRpcError extends BaseError {
	/**
	 * @param {{code: number; message: string; data?: import('./ZevmEngine.js').JsonValue}} error JSON-RPC error object returned by the backend.
	 */
	constructor(error) {
		super(error.message, {}, 'NativeRpcError', error.code)
		if (error.data !== undefined) {
			/** @type {import('./ZevmEngine.js').JsonValue | undefined} */
			this.data = error.data
		}
	}
}
