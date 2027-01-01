import { NativeRpcError } from './NativeRpcError.js'

/** @typedef {import('./ZevmEngineEvents.js').ZevmEngineEvents['rpcComplete'][0]} Completion */

/**
 * Inspect response envelopes only. Never traverse results or error data, match IDs against
 * requests, or change a raw reply. Treat any malformed batch member as an invalid response.
 * @param {string | null | undefined} response
 * @returns {Completion['outcome']}
 */
const rawOutcome = (response) => {
	if (response === null) return 'no_response'
	if (typeof response !== 'string') return 'invalid_response'
	try {
		const parsed = JSON.parse(response)
		const replies = Array.isArray(parsed) ? parsed : [parsed]
		if (!replies.length) return 'invalid_response'
		let failed = false
		for (const reply of replies) {
			if (reply?.jsonrpc !== '2.0') return 'invalid_response'
			if (reply.id !== null && typeof reply.id !== 'string' && !Number.isFinite(reply.id)) return 'invalid_response'
			const hasError = Object.hasOwn(reply, 'error')
			if (hasError === Object.hasOwn(reply, 'result')) return 'invalid_response'
			if (hasError) {
				if (!Number.isInteger(reply.error?.code) || typeof reply.error?.message !== 'string') return 'invalid_response'
				failed = true
			}
		}
		return failed ? 'rpc_error' : 'success'
	} catch {
		return 'invalid_response'
	}
}

/** Return monotonic milliseconds where supported, including in a browser or worker. */
const now = () => {
	try {
		return globalThis.performance?.now() ?? Date.now()
	} catch {
		// Hosts may restrict high-resolution clocks. Never fail a dispatch for lack of timing.
		return Number.NaN
	}
}

/**
 * Start timing one public backend dispatch only when subscribed. Stop before block polling,
 * response decoding or listener delivery. Keep backend exceptions opaque, including exceptions
 * thrown by an injected backend that happen to be NativeRpcError instances.
 * @param {import('./ZevmEngine.js').ZevmEngine['events']} events Engine observers.
 * @param {Completion['api']} api Entry point used for the dispatch.
 * @returns {undefined | {
 *   received: () => void
 *   success: (raw?: string | null) => void
 *   failure: (error: unknown) => void
 * }}
 */
export const startRpcObservation = (events, api) => {
	if (events.listenerCount('rpcComplete') === 0) return
	const start = now()
	/** @type {number | undefined} */
	let elapsed
	const duration = () => {
		const ms = now() - start
		return Number.isFinite(ms) ? Math.max(0, ms) : 0
	}
	/** @param {Completion['outcome']} outcome */
	const emit = (outcome) => {
		events.emit('rpcComplete', Object.freeze({ api, outcome, durationMs: elapsed ?? duration() }))
	}
	return {
		received: () => {
			elapsed = duration()
		},
		success: (raw) => emit(api === 'request' ? 'success' : rawOutcome(raw)),
		failure: (error) => {
			if (elapsed === undefined) emit('backend_error')
			else emit(error instanceof NativeRpcError ? 'rpc_error' : 'invalid_response')
		},
	}
}
