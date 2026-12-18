import { WebSocket, WebSocketServer } from 'ws'
import { createRpcConnection } from './internal/createRpcConnection.js'
import { getMaxSubscriptions } from './internal/getMaxSubscriptions.js'
import { validateServerLimit } from './internal/validateLimit.js'

/** Maximum unread messages queued per WebSocket connection before closing for backpressure. */
const DEFAULT_MAX_PENDING_MESSAGES = 1024

/** Maximum buffered outbound bytes per WebSocket connection before dropping stalled peers. */
const DEFAULT_MAX_BUFFERED_AMOUNT = 16 * 1024 * 1024

/** Attach native JSON-RPC and subscriptions to an HTTP server.
 * @param {import('./Client.js').Client} client
 * @param {import('node:http').Server} server
 * @param {{maxPayload?: number; maxBatchSize?: number; path?: string; maxSubscriptions?: number}} [options] `maxSubscriptions` caps live
 * `eth_subscribe` subscriptions per connection (default 256, or `Infinity` for no cap).
 * @throws {RangeError} If any numeric limit option is invalid.
 * @returns {WebSocketServer}
 */
export function createWebSocketServer(client, server, options = {}) {
	const maxSubscriptions = getMaxSubscriptions(options.maxSubscriptions)
	const maxPayload = validateServerLimit('maxPayload', options.maxPayload, 1024 * 1024, { min: 1 })
	const maxBatchSize = validateServerLimit('maxBatchSize', options.maxBatchSize, Number.POSITIVE_INFINITY, {
		allowInfinity: true,
	})
	const wss = new WebSocketServer({
		server,
		maxPayload,
		...(options.path === undefined ? {} : { path: options.path }),
	})
	// `ws` forwards `http.Server` 'error' events (e.g. EADDRINUSE) onto `wss`. Consume them here
	// so callers handling `server.on('error', ...)` do not crash with ERR_UNHANDLED_ERROR.
	wss.on('error', () => {})
	/** @type {Set<Promise<void>>} */
	const cleanups = new Set()
	wss.on('connection', (socket) => {
		// ws closes malformed/oversized frames itself; consume its error event
		// so a peer's protocol violation cannot terminate the host process.
		socket.on('error', () => {})
		let aborted = false
		let pending = 0
		const connection = createRpcConnection(
			client.transport.tevm,
			(json) => {
				if (aborted || socket.readyState !== WebSocket.OPEN) return
				if (socket.bufferedAmount > DEFAULT_MAX_BUFFERED_AMOUNT) {
					aborted = true
					socket.terminate()
					return
				}
				socket.send(json)
			},
			{ maxSubscriptions, maxBatchSize },
		)
		let queue = Promise.resolve()
		socket.on('message', (data) => {
			if (aborted) return
			if (pending >= DEFAULT_MAX_PENDING_MESSAGES) {
				aborted = true
				socket.close(1008, 'Message queue overflow')
				return
			}
			pending++
			const text = data.toString()
			queue = queue
				.then(() => (aborted ? undefined : connection.rpc(text)))
				.catch(() => {
					if (!aborted) {
						aborted = true
						socket.close(1011, 'Native engine unavailable')
					}
				})
				.finally(() => {
					pending--
				})
		})
		const cleanup = new Promise((resolve) =>
			socket.once('close', () => {
				aborted = true
				resolve(undefined)
			}),
		)
			.then(() => queue)
			.then(() => connection.close())
			.catch(() => {})
		cleanups.add(cleanup)
		void cleanup.finally(() => cleanups.delete(cleanup))
	})
	const closeWs = wss.close.bind(wss)
	wss.close = (callback) => {
		for (const socket of wss.clients) socket.terminate()
		closeWs((error) => {
			void Promise.allSettled(cleanups).then(() => callback?.(error))
		})
	}
	const closeHttp = server.close.bind(server)
	server.close = (callback) => {
		wss.close()
		return closeHttp((error) => {
			void Promise.allSettled(cleanups).then(() => callback?.(error))
		})
	}
	return wss
}
