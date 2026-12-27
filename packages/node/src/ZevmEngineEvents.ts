import type { ConsoleLogEvent } from './ConsoleLogEvent.js'
import type { EngineRequest, JsonValue } from './ZevmEngine.js'

/**
 * Events emitted on `ZevmEngine.events`, mapped to their listener arguments.
 * Listeners are observers: an error thrown by one is delivered to `error` listeners
 * and never changes the result of the RPC request that triggered it.
 */
export type ZevmEngineEvents = {
	/** A `request()` call is about to be dispatched. */
	request: [request: EngineRequest]
	/** A `request()` call succeeded. */
	response: [response: { request: EngineRequest; result: JsonValue }]
	/**
	 * One immutable summary per public backend dispatch, including failures. Subscribe before
	 * dispatch to enable timing and raw response classification. Internal engine calls are excluded.
	 * A raw batch counts once. No request or response values are included.
	 */
	rpcComplete: [
		completion: {
			/** Public API that dispatched the call. */
			readonly api: 'request' | 'rpc'
			/** A malformed raw reply takes precedence over an error in another batch member. */
			readonly outcome: 'success' | 'rpc_error' | 'backend_error' | 'invalid_response' | 'no_response'
			/** Backend elapsed time in milliseconds, excluding queueing, polling and decoding. */
			readonly durationMs: number
		},
	]
	/**
	 * A newly observed block, as returned by `eth_getBlockByNumber`. The first listener
	 * records the head before queued requests run. Polling compares heights after each
	 * dispatch, so replacements at the same height within one raw batch are invisible.
	 */
	block: [block: JsonValue]
	/** A decoded Hardhat `console.log` call. Requires the `consoleLog` option. */
	consoleLog: [event: ConsoleLogEvent]
	/**
	 * Observer work failed after a request was dispatched: a listener or `consoleLog` handler threw,
	 * the console log drain failed, or a block fetch failed. Dropped when there is no `error` listener.
	 */
	error: [error: unknown]
	/** The engine closed. Listeners are removed after this event. */
	close: []
}
