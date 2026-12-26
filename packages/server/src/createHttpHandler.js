import { getRequestBody } from './internal/getRequestBody.js'
import { validateServerLimit } from './internal/validateLimit.js'

const ENGINE_UNAVAILABLE_BODY = JSON.stringify({
	jsonrpc: '2.0',
	id: null,
	error: { code: -32603, message: 'Native engine unavailable' },
})

/** @param {import('node:http').ServerResponse} res */
const canWriteResponse = (res) => !res.headersSent && !res.writableEnded && !res.destroyed

/**
 * Close the request socket after flushing an oversized 413 rejection so Node does not drain
 * an unbounded unread body over a keep-alive connection.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
const sendOversized = (req, res) => {
	if (!canWriteResponse(res)) return
	res.writeHead(413, { Connection: 'close' }).end(() => {
		if (typeof req.destroy === 'function') req.destroy()
	})
}

/** @type {WeakMap<import('node:net').Socket, { timeout: number; reads: number }>} */
const socketReads = new WeakMap()

/**
 * Read the request body under an explicit total deadline so byte-trickling (Slowloris) cannot
 * hold connections open past `requestTimeout`, and clear both timers before RPC execution runs.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} maxBodySize
 * @param {number} requestTimeout
 */
const readBoundedBody = async (req, maxBodySize, requestTimeout) => {
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer
	const socket = req.socket
	const bounded = Number.isFinite(requestTimeout)
	// Overlapping requests share one socket. Only the first sees the original idle timeout.
	const shared =
		bounded && socket && typeof req.setTimeout === 'function'
			? (socketReads.get(socket) ?? { timeout: socket.timeout ?? 0, reads: 0 })
			: undefined
	if (shared) {
		shared.reads++
		socketReads.set(socket, shared)
	}
	try {
		if (bounded) {
			if (typeof req.setTimeout === 'function') req.setTimeout(requestTimeout, () => req.destroy())
			if (typeof req.destroy === 'function') {
				timer = setTimeout(() => req.destroy(), requestTimeout)
				timer.unref?.()
			}
		}
		return await getRequestBody(req, { maxBodySize })
	} finally {
		if (timer !== undefined) clearTimeout(timer)
		// Restore the server timer after the last body, before waiting on the engine.
		if (shared) {
			shared.reads--
			if (shared.reads === 0) {
				socketReads.delete(socket)
				socket.setTimeout?.(shared.timeout)
			}
		}
	}
}

/**
 * Check whether a JSON batch body exceeds `maxBatchSize`.
 * @param {string} body
 * @param {number} maxBatchSize
 * @returns {boolean}
 */
const exceedsBatchLimit = (body, maxBatchSize) => {
	if (!Number.isFinite(maxBatchSize)) return false
	let i = 0
	while (i < body.length && body.charCodeAt(i) <= 32) i++
	if (body.charCodeAt(i) !== 91 /* '[' */) return false
	try {
		const parsed = JSON.parse(body)
		return Array.isArray(parsed) && parsed.length > maxBatchSize
	} catch {
		/* The native parser returns the JSON-RPC parse error. */
		return false
	}
}

/**
 * Expose the native JSON-RPC dispatcher over HTTP. Parsing, batches, error
 * encoding and notification semantics are owned by ZEVM.
 * @param {import('./Client.js').Client} client
 * @param {{maxBodySize?: number; maxBatchSize?: number; requestTimeout?: number; cors?: boolean}} [options]
 * @returns {import('node:http').RequestListener}
 */
export function createHttpHandler(client, options = {}) {
	const maxBodySize = validateServerLimit('maxBodySize', options.maxBodySize, 1024 * 1024, { allowInfinity: true })
	const maxBatchSize = validateServerLimit('maxBatchSize', options.maxBatchSize, Number.POSITIVE_INFINITY, {
		allowInfinity: true,
	})
	const requestTimeout = validateServerLimit('requestTimeout', options.requestTimeout, 30_000, {
		allowInfinity: true,
		min: 1,
	})
	const allowHeader = options.cors ? 'POST, OPTIONS' : 'POST'
	return async (req, res) => {
		if (!canWriteResponse(res)) return
		if (options.cors) {
			res.setHeader('Access-Control-Allow-Origin', '*')
			res.setHeader('Access-Control-Allow-Headers', 'content-type')
			res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
			if (req.method === 'OPTIONS') return void res.writeHead(204).end()
		}
		if (req.method !== 'POST') return void res.writeHead(405, { Allow: allowHeader }).end()
		const body = await readBoundedBody(req, maxBodySize, requestTimeout)
		if (!canWriteResponse(res)) return
		if (typeof body !== 'string') {
			if (body.kind === 'oversized') return sendOversized(req, res)
			const status = body.kind === 'invalid' ? 400 : 500
			return void res.writeHead(status).end()
		}
		if (exceedsBatchLimit(body, maxBatchSize)) return sendOversized(req, res)
		/** @type {string | null} */
		let response
		try {
			response = await client.transport.tevm.rpc(body)
		} catch {
			if (canWriteResponse(res)) res.writeHead(503, { 'Content-Type': 'application/json' }).end(ENGINE_UNAVAILABLE_BODY)
			return
		}
		if (!canWriteResponse(res)) return
		if (response === null) return void res.writeHead(204).end()
		res.writeHead(200, { 'Content-Type': 'application/json' }).end(response)
	}
}
