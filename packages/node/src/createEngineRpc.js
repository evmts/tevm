import { cloneValue } from './cloneValue.js'
import { CONSOLE_LOG_METHODS, executesConsoleLogMethod } from './createConsoleLogDrain.js'
import { parseRpcResponse } from './parseRpcResponse.js'
import { startRpcObservation } from './startRpcObservation.js'

/**
 * Parse a cached JSON text into a fresh value for observers, isolating listeners from each other
 * and from the caller's result.
 * @template T
 * @param {string} json
 * @returns {T}
 */
const parseJson = (json) => JSON.parse(json)

/**
 * Serialize a caller's EIP-1193 request once at call time (without `jsonrpc`/`id`) so later caller
 * mutations cannot alter the dispatched payload, `toJSON()` is honored, and invalid values fail
 * before entering the queue or consuming a request ID.
 * @param {import('./ZevmEngine.js').EngineRequest} request
 * @param {string} method
 * @returns {string}
 */
const serializeSubmitted = (request, method) => {
	const { jsonrpc: _jsonrpc, id: _id, ...rest } = /** @type {Record<string, unknown>} */ (request)
	return JSON.stringify({ ...rest, method })
}

/**
 * Create the structured and raw RPC methods. Both enqueue synchronously, preserving the order of
 * submissions and shutdown. Observer failures are reported without altering an RPC result.
 * @param {{
 *   enqueue: <T>(operation: () => Promise<T>) => Promise<T>
 *   ready: () => Promise<void>
 *   isReady?: () => boolean
 *   isClosed: () => boolean
 *   nextId: () => number
 *   getBackend: () => import('./ZevmEngine.js').ZevmBackend
 *   events: import('./ZevmEngine.js').ZevmEngine['events']
 *   blocks: ReturnType<typeof import('./createBlockPoller.js').createBlockPoller>
 *   logs: ReturnType<typeof import('./createConsoleLogDrain.js').createConsoleLogDrain>
 *   observe: (work: () => Promise<void>) => Promise<void>
 *   reportError: (error: unknown) => void
 * }} context
 * @returns {Pick<import('./ZevmEngine.js').ZevmEngine, 'request' | 'rpc'>}
 */
export const createEngineRpc = ({
	enqueue,
	ready,
	isReady,
	isClosed,
	nextId,
	getBackend,
	events,
	blocks,
	logs,
	observe,
	reportError,
}) => {
	/**
	 * Run synchronous observer delivery. A payload that cannot be copied is reported, never thrown.
	 * @param {() => void} deliver
	 */
	const notify = (deliver) => {
		try {
			deliver()
		} catch (error) {
			reportError(error)
		}
	}
	return {
		// Enqueue synchronously so calls run in the order they were issued, including
		// relative to close(). Initialization is first in the queue and has settled by then.
		request: (request) => {
			const method = request?.method
			if (!request || typeof request !== 'object' || Array.isArray(request) || typeof method !== 'string')
				return Promise.reject(new TypeError('invalid request: expected an object with a string `method`'))
			/** @type {string} */
			let submittedJson
			try {
				submittedJson = serializeSubmitted(request, method)
			} catch (error) {
				return Promise.reject(error)
			}
			const tail = submittedJson.slice(1)
			return enqueue(async () => {
				if (!isReady?.()) await ready()
				if (isClosed()) throw new Error('engine is closed')
				// A request observer may itself subscribe to blocks. Record the head before dispatch.
				if (events.listenerCount('request') > 0) notify(() => events.emit('request', parseJson(submittedJson)))
				if (blocks.needsBaseline()) await blocks.poll()
				const requestId = nextId()
				const json = `{"jsonrpc":"2.0","id":${requestId},${tail}`
				const observation = startRpcObservation(events, 'request')
				// Drain even when execution fails: Hardhat prints logs emitted before a revert.
				// Observer work in `finally` never throws, so it cannot replace the result or mask the error.
				try {
					const response = await getBackend().rpc(json)
					observation?.received()
					if (events.listenerCount('block') > 0) await blocks.poll()
					const result = parseRpcResponse(response, requestId)
					// Listeners receive copies, so they cannot change the result returned to the caller.
					if (events.listenerCount('response') > 0)
						notify(() =>
							events.emit('response', {
								request: parseJson(submittedJson),
								result: cloneValue(result),
							}),
						)
					observation?.success()
					return result
				} catch (error) {
					observation?.failure(error)
					throw error
				} finally {
					if (logs.isSupported() && CONSOLE_LOG_METHODS.has(method)) await observe(logs.drain)
				}
			})
		},
		rpc: (json) => {
			if (typeof json !== 'string') return Promise.reject(new TypeError('rpc expects a JSON string'))
			return enqueue(async () => {
				if (!isReady?.()) await ready()
				if (isClosed()) throw new Error('engine is closed')
				if (blocks.needsBaseline()) await blocks.poll()
				const observation = startRpcObservation(events, 'rpc')
				try {
					const response = await getBackend().rpc(json)
					observation?.received()
					if (events.listenerCount('block') > 0) await blocks.poll()
					observation?.success(response)
					return response
				} catch (error) {
					observation?.failure(error)
					throw error
				} finally {
					if (logs.isSupported() && executesConsoleLogMethod(json)) await observe(logs.drain)
				}
			})
		},
	}
}
