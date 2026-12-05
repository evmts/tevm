import { CONSOLE_LOG_METHODS, executesConsoleLogMethod } from './createConsoleLogDrain.js'
import { parseRpcResponse } from './parseRpcResponse.js'

/**
 * Copy a JSON-RPC payload for an observer, so a listener that mutates it cannot change the
 * dispatched request or the caller's result. Falls back to a JSON round trip where
 * `structuredClone` is missing or rejects the value.
 * @template T
 * @param {T} value
 * @returns {T}
 */
const snapshot = (value) => {
	try {
		return structuredClone(value)
	} catch {
		return JSON.parse(JSON.stringify(value))
	}
}

/**
 * Create the structured and raw RPC methods. Both enqueue synchronously, preserving the order of
 * submissions and shutdown. Observer failures are reported without altering an RPC result.
 * @param {{
 *   enqueue: <T>(operation: () => Promise<T>) => Promise<T>
 *   ready: () => Promise<void>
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
		request: async (request) => {
			const method = request?.method
			if (!request || typeof request !== 'object' || typeof method !== 'string')
				throw new TypeError('invalid request: expected an object with a string `method`')
			const submitted = snapshot({ ...request, method })
			return enqueue(async () => {
				await ready()
				if (isClosed()) throw new Error('engine is closed')
				// Serialize before any observer runs: a listener cannot change the dispatched request.
				const requestId = nextId()
				const json = JSON.stringify({ ...submitted, jsonrpc: '2.0', id: requestId })
				if (events.listenerCount('request') > 0) notify(() => events.emit('request', snapshot(submitted)))
				// Drain even when execution fails: Hardhat prints logs emitted before a revert.
				// Observer work in `finally` never throws, so it cannot replace the result or mask the error.
				try {
					const response = await getBackend().rpc(json)
					await blocks.poll()
					const result = parseRpcResponse(response, requestId)
					// Listeners receive copies, so they cannot change the result returned to the caller.
					if (events.listenerCount('response') > 0)
						notify(() => events.emit('response', { request: submitted, result: snapshot(result) }))
					return result
				} finally {
					if (CONSOLE_LOG_METHODS.has(method)) await observe(logs.drain)
				}
			})
		},
		rpc: (json) =>
			enqueue(async () => {
				await ready()
				if (isClosed()) throw new Error('engine is closed')
				try {
					const response = await getBackend().rpc(json)
					await blocks.poll()
					return response
				} finally {
					if (logs.isSupported() && executesConsoleLogMethod(json)) await observe(logs.drain)
				}
			}),
	}
}
