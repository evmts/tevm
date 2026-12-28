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

/** Small reads that a run needs in large numbers. */
const BATCHED = new Set(['eth_getBalance', 'eth_getTransactionCount', 'eth_getCode', 'eth_getStorageAt'])
/** Batch sizes to try. Free endpoints refuse more than 3, 10 or 50 calls. */
const BATCH_SIZES = [50, 10, 3, 1]

/** A rate limit is about the number of calls, so a limited batch does not become smaller than this. */
const LIMITED_BATCH_SIZE = 10
const PARALLEL_BATCHES = 4

/** @typedef {{result?: unknown, error?: string, retry?: string, limited?: boolean, again?: true}} Outcome */
/** @typedef {{method: string, params: unknown[]}} Call */

/** @param {any} body @param {number} status @returns {Outcome} */
const toOutcome = (body, status) => {
	if (body === null || typeof body !== 'object') return { error: `HTTP ${status} without a JSON-RPC body` }
	if (body.error) {
		const message = String(body.error.message ?? body.error.code ?? 'unknown error')
		return body.error.code === -32005 || /rate limit|too many requests|request limit/i.test(message)
			? { retry: message, limited: true }
			: { error: message }
	}
	return body.result === undefined ? { error: `HTTP ${status} without a result` } : { result: body.result }
}

/**
 * Creates a JSON-RPC caller for one HTTP endpoint. It slows down when the endpoint limits it, retries failed requests,
 * refuses redirects (a redirect could leave the validated host), and removes the endpoint URL and its key from every
 * error.
 *
 * State reads that wait at the same time share one HTTP request. Free endpoints accept between 1 and 200 calls in a
 * batch, so a refused batch is sent again in smaller ones.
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
	let batchSize = 50
	const pacer = createRequestPacer()
	/** @param {ReadonlyArray<Call>} calls @returns {Promise<Outcome[]>} One outcome for each call. */
	const post = async (calls) => {
		const isBatch = calls.length > 1
		/** @param {Outcome} outcome */
		const shrink = (outcome) => {
			const smaller = BATCH_SIZES.find((size) => size < calls.length) ?? 1
			batchSize = Math.min(batchSize, outcome.again ? smaller : Math.max(smaller, LIMITED_BATCH_SIZE))
			return calls.map(() => outcome)
		}
		const items = calls.map((call) => ({ jsonrpc: '2.0', id: ++id, ...call }))
		const timeout = AbortSignal.timeout(timeoutMs)
		const response = await fetcher(url, {
			method: 'POST',
			redirect: 'error',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(isBatch ? items : items[0]),
			signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
		})
		const limited = response.status === 429
		if (limited || response.status >= 500) {
			await response.body?.cancel()
			const outcome = { retry: `HTTP ${response.status}`, limited }
			return isBatch ? shrink(outcome) : [outcome]
		}
		const text = await readBody(response)
		/** @type {any} */
		let body
		try {
			body = JSON.parse(text)
		} catch {
			body = undefined
		}
		if (!isBatch) return [toOutcome(body, response.status)]
		if (!response.ok || !Array.isArray(body)) return shrink({ again: true })
		const answers = new Map(body.map((answer) => [answer?.id, answer]))
		if (items.some((item) => !answers.has(item.id))) shrink({ again: true })
		return items.map((item) =>
			answers.has(item.id) ? toOutcome(answers.get(item.id), response.status) : { again: true },
		)
	}
	/** @type {Array<Call & {resolve: (outcome: Promise<Outcome> | Outcome) => void, reject: (reason: unknown) => void}>} */
	const waiting = []
	let isScheduled = false
	let running = 0
	/** Sends the waiting reads, each as soon as the pacer allows another request. */
	const drain = () => {
		isScheduled = false
		for (let left = waiting.length; left > 0 && (batchSize === 1 || running < PARALLEL_BATCHES); left -= batchSize) {
			running++
			void pacer.run(async () => {
				const calls = waiting.splice(0, batchSize)
				try {
					const outcomes = calls.length > 0 ? await post(calls.map(({ method, params }) => ({ method, params }))) : []
					for (const [index, { resolve }] of calls.entries()) resolve(/** @type {Outcome} */ (outcomes[index]))
				} catch (error) {
					for (const { reject } of calls) reject(error)
				}
				running--
				if (waiting.length > 0) schedule()
			})
		}
	}
	const schedule = () => {
		if (isScheduled) return
		isScheduled = true
		setTimeout(drain, 0)
	}
	/** @param {string} method @param {unknown[]} params @returns {Promise<Outcome>} */
	const attempt = (method, params) =>
		BATCHED.has(method)
			? new Promise((resolve, reject) => {
					waiting.push({ method, params, resolve, reject })
					schedule()
				})
			: pacer.run(async () => /** @type {Outcome} */ ((await post([{ method, params }]))[0]))
	return async (method, params) => {
		for (let round = 0; ; round++) {
			/** @type {Outcome} */
			let outcome
			try {
				outcome = await attempt(method, params)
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
			if (outcome.again) {
				// The endpoint refused the batch, not this read.
				round--
				continue
			}
			const delay = (outcome.limited ? RATE_LIMIT_DELAYS_MS : RETRY_DELAYS_MS)[round]
			if (outcome.error !== undefined || delay === undefined)
				throw new Error(
					`${method}: ${redact(String(outcome.error ?? outcome.retry), url)}${outcome.limited ? '. The endpoint limits how many requests it accepts. Wait a minute, or use another endpoint' : ''}`,
				)
			if (outcome.limited) pacer.refused(delay)
			else await sleep(delay)
			if (options.signal?.aborted) throw new Error(`${method}: the time budget ran out`)
		}
	}
}
