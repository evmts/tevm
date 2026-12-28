import { createRequestPacer } from './createRequestPacer.js'

const MAX_RESPONSE_BYTES = 32 * 1024 * 1024
const RETRY_DELAYS_MS = [250, 1000]
const RATE_LIMIT_DELAYS_MS = [250, 500, 1000, 2000, 3000]

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** @param {string} text @param {string} url */
const redact = (text, url) => {
	let safe = text.split(url).join('<rpc url>')
	const { pathname, search } = new URL(url)
	for (const secret of [pathname + search, search.slice(1), ...pathname.split('/')])
		if (secret.length >= 8) safe = safe.split(secret).join('<redacted>')
	return safe.replace(/\s+/g, ' ').slice(0, 200)
}

/**
 * Reads a response body with a hard size limit.
 * @param {Response} response
 */
const readBody = async (response) => {
	const reader = response.body?.getReader()
	if (!reader) return ''
	const decoder = new TextDecoder()
	let size = 0
	let text = ''
	for (;;) {
		const { done, value } = await reader.read()
		if (done) return text + decoder.decode()
		size += value.byteLength
		if (size > MAX_RESPONSE_BYTES) {
			await reader.cancel()
			throw new Error('response exceeds 32 MiB')
		}
		text += decoder.decode(value, { stream: true })
	}
}

/**
 * Creates a JSON-RPC caller for one HTTP endpoint. It slows down when the endpoint limits it, retries failed requests, refuses redirects (a redirect
 * could leave the validated host), and removes the endpoint URL and its key from every error.
 *
 * @param {string} url - Validated HTTP(S) endpoint.
 * @param {{signal?: AbortSignal, fetch?: typeof globalThis.fetch, timeoutMs?: number}} [options] - Deadline, transport and time limit for one request.
 * @returns {(method: string, params: unknown[]) => Promise<any>} Resolves with the JSON-RPC result.
 *
 * @example
 * ```js
 * import { createRpcRequester } from './createRpcRequester.js'
 *
 * const request = createRpcRequester('http://127.0.0.1:8545')
 * await request('eth_chainId', [])
 * ```
 */
export const createRpcRequester = (url, options = {}) => {
	const fetcher = options.fetch ?? globalThis.fetch
	const timeoutMs = options.timeoutMs ?? 15_000
	let id = 0
	const pacer = createRequestPacer()
	/** @param {string} method @param {unknown[]} params */
	const attempt = async (method, params) => {
		const timeout = AbortSignal.timeout(timeoutMs)
		const response = await fetcher(url, {
			method: 'POST',
			redirect: 'error',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
			signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
		})
		if (response.status === 429 || response.status >= 500) {
			await response.body?.cancel()
			return { retry: `HTTP ${response.status}`, limited: response.status === 429 }
		}
		const text = await readBody(response)
		/** @type {{result?: unknown, error?: {code?: number, message?: string}} | null | undefined} */
		let body
		try {
			body = JSON.parse(text)
		} catch {
			body = undefined
		}
		if (body === null || typeof body !== 'object') return { error: `HTTP ${response.status} without a JSON-RPC body` }
		if (body.error) {
			const message = String(body.error.message ?? body.error.code ?? 'unknown error')
			return body.error.code === -32005 || /rate limit|too many requests/i.test(message)
				? { retry: message, limited: true }
				: { error: message }
		}
		if (body.result === undefined) return { error: `HTTP ${response.status} without a result` }
		return { result: body.result }
	}
	return async (method, params) => {
		for (let round = 0; ; round++) {
			/** @type {{result?: unknown, retry?: string, limited?: boolean, error?: string}} */
			let outcome
			try {
				outcome = await pacer.run(() => attempt(method, params))
			} catch (cause) {
				const reason =
					cause instanceof Error
						? `${cause.message}${cause.cause instanceof Error ? ` (${cause.cause.message})` : ''}`
						: String(cause)
				if (options.signal?.aborted) throw new Error(`${method}: the time budget ran out`)
				// One lost answer is retried. A second one means that the endpoint is not answering.
				outcome =
					cause instanceof Error && cause.name === 'TimeoutError'
						? { [round === 0 ? 'retry' : 'error']: `no answer within ${timeoutMs / 1000} seconds` }
						: { retry: reason }
			}
			if ('result' in outcome) return outcome.result
			const delay = (outcome.limited ? RATE_LIMIT_DELAYS_MS : RETRY_DELAYS_MS)[round]
			if (outcome.error !== undefined || delay === undefined)
				throw new Error(`${method}: ${redact(String(outcome.error ?? outcome.retry), url)}`)
			if (outcome.limited) pacer.refused(delay)
			else await sleep(delay)
			if (options.signal?.aborted) throw new Error(`${method}: the time budget ran out`)
		}
	}
}
