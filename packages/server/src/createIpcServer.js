import { createServer } from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import { createRpcConnection } from './internal/createRpcConnection.js'
import { createJsonRpcFrameExtractor } from './internal/extractJsonRpcFrames.js'
import { getMaxSubscriptions } from './internal/getMaxSubscriptions.js'
import { validateServerLimit } from './internal/validateLimit.js'

/** Maximum unread frames queued per IPC connection before closing for backpressure. */
const DEFAULT_MAX_PENDING_FRAMES = 1024

/** Maximum buffered outbound bytes per IPC socket before closing stalled peers. */
const DEFAULT_MAX_WRITABLE_BYTES = 16 * 1024 * 1024

/**
 * Drain replies on a client half-close. A full disconnect stops writes immediately,
 * but cleanup must still wait for any RPC in flight.
 * @param {import('node:net').Socket} socket
 * @param {() => Promise<void>} getQueue
 * @param {() => void} onClose
 * @returns {Promise<void>}
 */
const waitForSocketClose = (socket, getQueue, onClose) =>
	new Promise((resolve) => {
		socket.once('end', () => {
			void getQueue().then(() => {
				if (!socket.destroyed && !socket.writableEnded) socket.end()
			})
		})
		socket.once('close', () => {
			onClose()
			resolve(getQueue())
		})
	})

/** Create an IPC server supporting native RPC and connection-scoped subscriptions.
 * @param {import('./Client.js').Client} client
 * @param {import('node:net').ServerOpts} [options] By default, when the client finishes
 * writing, the server sends all queued replies before closing. Set `allowHalfOpen`
 * to `false` to close immediately when the client finishes writing.
 * @param {{maxMessageSize?: number; maxBatchSize?: number; maxSubscriptions?: number}} [limits] `maxSubscriptions` caps live
 * `eth_subscribe` subscriptions per connection (default 256, or `Infinity` for no cap).
 * @throws {RangeError} If any numeric limit option is invalid.
 * @returns {import('node:net').Server}
 */
export function createIpcServer(client, options = {}, limits = {}) {
	const maxSubscriptions = getMaxSubscriptions(limits.maxSubscriptions)
	const maxMessageSize = validateServerLimit('maxMessageSize', limits.maxMessageSize, 1024 * 1024, { min: 1 })
	const maxBatchSize = validateServerLimit('maxBatchSize', limits.maxBatchSize, Number.POSITIVE_INFINITY, {
		allowInfinity: true,
	})
	/** @type {Set<import('node:net').Socket>} */
	const sockets = new Set()
	/** @type {Set<Promise<void>>} */
	const cleanups = new Set()
	const server = createServer({ ...options, allowHalfOpen: options.allowHalfOpen ?? true }, (socket) => {
		sockets.add(socket)
		let aborted = false
		let pending = 0
		const abort = () => {
			aborted = true
			if (!socket.destroyed) socket.destroy()
		}
		socket.on('error', abort)
		const decoder = new StringDecoder('utf8')
		const extractor = createJsonRpcFrameExtractor()
		let queue = Promise.resolve()
		const connection = createRpcConnection(
			client.transport.tevm,
			(json) => {
				if (aborted || socket.destroyed || socket.writableEnded) return
				if (socket.writableLength > DEFAULT_MAX_WRITABLE_BYTES) return abort()
				socket.write(`${json}\n`)
			},
			{ maxSubscriptions, maxBatchSize },
		)
		socket.on('data', (data) => {
			if (aborted) return
			// The limit applies to each frame and to the unframed remainder, not to a
			// chunk that carries many complete small frames.
			const frames = extractor.push(decoder.write(data))
			if (
				extractor.remainingBytes() > maxMessageSize ||
				frames.some((frame) => Buffer.byteLength(frame, 'utf8') > maxMessageSize)
			)
				return abort()
			for (const frame of frames) {
				if (aborted) return
				if (pending >= DEFAULT_MAX_PENDING_FRAMES) return abort()
				pending++
				queue = queue
					.then(() => (aborted ? undefined : connection.rpc(frame)))
					.catch(abort)
					.finally(() => {
						pending--
					})
			}
		})
		const onClose = () => {
			aborted = true
			sockets.delete(socket)
		}
		const cleanup = waitForSocketClose(socket, () => queue, onClose).then(() => connection.close())
		cleanups.add(cleanup)
		void cleanup.finally(() => cleanups.delete(cleanup))
	})
	const closeServer = server.close.bind(server)
	server.close = (callback) => {
		for (const socket of sockets) socket.destroy()
		return closeServer((error) => {
			void Promise.allSettled(cleanups).then(() => callback?.(error))
		})
	}
	return server
}
