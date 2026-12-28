/**
 * Rejects the requests that are open when a signal aborts. Requests made afterwards run normally, so the work that
 * follows an optional stage still has an endpoint to read from.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {AbortSignal} signal - End of the optional stage.
 * @returns {(method: string, params: unknown[]) => Promise<any>} JSON-RPC caller with the same results.
 *
 * @example
 * ```js
 * import { stopPendingRequests } from './stopPendingRequests.js'
 *
 * const limited = stopPendingRequests(request, AbortSignal.timeout(35_000))
 * ```
 */
export const stopPendingRequests = (request, signal) => {
	/** @type {Promise<never>} */
	const stopped = new Promise((_resolve, reject) => {
		signal.addEventListener('abort', () => reject(new Error('the time budget ran out')), { once: true })
	})
	stopped.catch(() => undefined)
	return (method, params) =>
		signal.aborted ? request(method, params) : Promise.race([request(method, params), stopped])
}
