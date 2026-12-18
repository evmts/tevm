import { getMaxSubscriptions } from './getMaxSubscriptions.js'
import { validateServerLimit } from './validateLimit.js'

/** @typedef {{jsonrpc: '2.0'; id: unknown; method: 'eth_subscribe' | 'eth_unsubscribe'; params?: import('@tevm/node').JsonValue[]}} SubscriptionRequest */
/** @typedef {{kind: string; filter?: string; last?: string; pendingHashes?: import('@tevm/node').JsonValue[]}} SubscriptionEntry */

const VALID_SUBSCRIPTION_KINDS = new Set(['newHeads', 'logs', 'newPendingTransactions', 'syncing'])

/** @param {unknown} value @returns {value is SubscriptionRequest} */
const isSubscriptionRequest = (value) =>
	value !== null &&
	typeof value === 'object' &&
	'jsonrpc' in value &&
	value.jsonrpc === '2.0' &&
	'id' in value &&
	'method' in value &&
	(value.method === 'eth_subscribe' || value.method === 'eth_unsubscribe')

/**
 * A backend that has dropped a filter answers `eth_getFilterChanges` with "filter not found".
 * @param {unknown} error
 */
const isFilterNotFound = (error) => {
	const cause = /** @type {{shortMessage?: unknown; message?: unknown} | null} */ (error)
	return [cause?.shortMessage, cause?.message].some(
		(message) => typeof message === 'string' && /filter\b.*\bnot found/i.test(message),
	)
}

/** @param {unknown} error */
const isEngineClosed = (error) =>
	error instanceof Error && /\bengine is closed\b|\bnode is closed\b/i.test(error.message)

/**
 * Ensure error `data` is safely JSON-serializable; omit unserializable values (BigInt/cycles).
 * @param {unknown} data
 * @returns {{ data?: unknown }}
 */
const safeErrorData = (data) => {
	if (data === undefined) return {}
	if (data === null || typeof data === 'string' || typeof data === 'boolean') return { data }
	if (typeof data === 'number') return Number.isFinite(data) ? { data } : {}
	try {
		const encoded = JSON.stringify(data)
		return encoded === undefined ? {} : { data: JSON.parse(encoded) }
	} catch {
		return {}
	}
}

/**
 * Convert a structured JSON-RPC error into a wire envelope; rethrow engine/transport faults.
 * @param {unknown} id
 * @param {unknown} error
 */
const toSubscriptionError = (id, error) => {
	if (isEngineClosed(error)) throw error
	const cause = /** @type {{code?: unknown; shortMessage?: unknown; message?: unknown; data?: unknown} | null} */ (
		error
	)
	if (typeof cause?.code !== 'number' || !Number.isSafeInteger(cause.code)) throw error
	const message =
		typeof cause.shortMessage === 'string'
			? cause.shortMessage
			: typeof cause.message === 'string'
				? cause.message
				: 'Internal error'
	return {
		jsonrpc: '2.0',
		id,
		error: { code: cause.code, message, ...safeErrorData(cause.data) },
	}
}

/**
 * Determine if a raw JSON-RPC payload cannot contain a subscription request and can skip host parsing.
 * Checking `\\u` preserves JSON Unicode escapes such as `eth_\\u0073ubscribe`.
 * @param {string} json
 * @param {number} maxBatchSize
 */
const canSkipHostParse = (json, maxBatchSize) =>
	!Number.isFinite(maxBatchSize) &&
	!json.includes('eth_subscribe') &&
	!json.includes('eth_unsubscribe') &&
	!json.includes('\\u')

/**
 * Poll a single subscription entry and emit notifications while preserving `newHeads` ordering.
 * @param {Pick<import('@tevm/node').ZevmEngine, 'request'>} engine
 * @param {string} id
 * @param {SubscriptionEntry} subscription
 * @param {{ syncCache: { loaded: boolean; result?: import('@tevm/node').JsonValue; state?: string }; isActive: (id: string) => boolean; notify: (id: string, result: import('@tevm/node').JsonValue) => void }} ctx
 */
const pollOneSubscription = async (engine, id, subscription, ctx) => {
	if (subscription.kind === 'syncing') {
		if (!ctx.syncCache.loaded) {
			const result = await engine.request({ method: 'eth_syncing' })
			ctx.syncCache = { loaded: true, result, state: JSON.stringify(result) }
		}
		if (
			ctx.syncCache.state !== undefined &&
			ctx.syncCache.state !== subscription.last &&
			ctx.syncCache.result !== undefined
		) {
			subscription.last = ctx.syncCache.state
			ctx.notify(id, ctx.syncCache.result)
		}
		return
	}
	const pending = subscription.pendingHashes ?? []
	if (pending.length === 0) {
		const changes = /** @type {import('@tevm/node').JsonValue[]} */ (
			await engine.request({ method: 'eth_getFilterChanges', params: [subscription.filter ?? ''] })
		)
		if (subscription.kind !== 'newHeads') {
			for (const change of changes) {
				if (!ctx.isActive(id)) return
				ctx.notify(id, change)
			}
			return
		}
		pending.push(...changes)
		subscription.pendingHashes = pending
	}
	while (pending.length > 0) {
		if (!ctx.isActive(id)) return
		const hash = pending[0]
		const block = await engine.request({ method: 'eth_getBlockByHash', params: [hash ?? '', false] })
		pending.shift()
		if (!ctx.isActive(id)) return
		if (block !== null) ctx.notify(id, block)
	}
}

/**
 * Retry uninstalling native filters whose earlier `eth_uninstallFilter` failed transiently.
 * @param {Pick<import('@tevm/node').ZevmEngine, 'request'>} engine
 * @param {Set<string>} retiring
 */
const drainRetiringFilters = async (engine, retiring) => {
	for (const filter of [...retiring]) {
		try {
			await engine.request({ method: 'eth_uninstallFilter', params: [filter] })
			retiring.delete(filter)
		} catch (error) {
			if (isFilterNotFound(error) || isEngineClosed(error)) retiring.delete(filter)
		}
	}
}

/**
 * Connection-scoped subscriptions backed by native filters. The host only
 * delivers events; ZEVM selects and stores logs, blocks and pending transactions.
 * @param {Pick<import('@tevm/node').ZevmEngine, 'request' | 'rpc'>} engine
 * @param {(json: string) => void} send
 * @param {{maxSubscriptions?: number; maxBatchSize?: number}} [options] `maxSubscriptions` caps live subscriptions on this
 * connection (default 256). An `eth_subscribe` over the cap fails with JSON-RPC error -32005.
 * @returns {{rpc: (json: string) => Promise<void>; close: () => Promise<void>}}
 */
export function createRpcConnection(engine, send, options = {}) {
	const maxSubscriptions = getMaxSubscriptions(options.maxSubscriptions)
	const maxBatchSize = validateServerLimit('maxBatchSize', options.maxBatchSize, Number.POSITIVE_INFINITY, {
		allowInfinity: true,
	})
	let installing = 0
	/** @type {Map<string, SubscriptionEntry>} */
	const subscriptions = new Map()
	/** @type {Set<string>} */
	const retiring = new Set()
	let nextId = 0
	let closed = false
	let polling = false
	/** @type {ReturnType<typeof setInterval> | undefined} */
	let timer

	const stopTimer = () => {
		clearInterval(timer)
		timer = undefined
	}
	const ensureTimer = () => {
		if (!closed && !timer && (subscriptions.size > 0 || retiring.size > 0)) {
			timer = setInterval(poll, 50)
			timer.unref()
		}
	}
	/** @param {string} id */
	const isActive = (id) => !closed && subscriptions.has(id)
	/** @param {string} id @param {import('@tevm/node').JsonValue} result */
	const notify = (id, result) => {
		if (isActive(id))
			send(JSON.stringify({ jsonrpc: '2.0', method: 'eth_subscription', params: { subscription: id, result } }))
	}
	const poll = async () => {
		if (polling || closed) return
		polling = true
		try {
			const ctx = { syncCache: { loaded: false }, isActive, notify }
			for (const [id, subscription] of subscriptions) {
				if (closed) break
				try {
					await pollOneSubscription(engine, id, subscription, ctx)
				} catch (error) {
					if (isEngineClosed(error)) {
						subscriptions.clear()
						retiring.clear()
						stopTimer()
						return
					}
					if (isFilterNotFound(error)) {
						subscriptions.delete(id)
					}
				}
			}
			if (!closed && retiring.size > 0) await drainRetiringFilters(engine, retiring)
			if (!subscriptions.size && !retiring.size) stopTimer()
		} finally {
			polling = false
		}
	}
	/** @param {string} kind @param {import('@tevm/node').JsonValue | undefined} criteria @returns {Promise<SubscriptionEntry | null>} */
	const install = async (kind, criteria) => {
		if (kind === 'syncing') {
			const last = JSON.stringify(await engine.request({ method: 'eth_syncing' }))
			return closed ? null : { kind, last }
		}
		const method =
			kind === 'newHeads' ? 'eth_newBlockFilter' : kind === 'logs' ? 'eth_newFilter' : 'eth_newPendingTransactionFilter'
		const filter = /** @type {string} */ (
			await engine.request({ method, params: kind === 'logs' ? [criteria ?? {}] : [] })
		)
		if (closed) {
			try {
				await engine.request({ method: 'eth_uninstallFilter', params: [filter] })
			} catch {
				/* Connection already closing. */
			}
			return null
		}
		return { kind, filter }
	}
	/** @param {SubscriptionRequest} request @param {Array<[string, SubscriptionEntry]>} pendingActivations */
	const dispatch = async (request, pendingActivations) => {
		const { id, params } = request
		if (id !== null && typeof id !== 'string' && typeof id !== 'number')
			return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
		const invalidParams = { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params' } }
		if (!Array.isArray(params)) return invalidParams
		try {
			if (request.method === 'eth_unsubscribe') {
				if (params.length !== 1 || typeof params[0] !== 'string') return invalidParams
				const subId = params[0]
				let subscription = subscriptions.get(subId)
				if (subscription) subscriptions.delete(subId)
				else {
					const pendingIndex = pendingActivations.findIndex(([pendingId]) => pendingId === subId)
					if (pendingIndex !== -1) subscription = pendingActivations.splice(pendingIndex, 1)[0]?.[1]
				}
				if (subscription?.filter) {
					try {
						await engine.request({ method: 'eth_uninstallFilter', params: [subscription.filter] })
					} catch (error) {
						if (!isFilterNotFound(error) && !isEngineClosed(error)) retiring.add(subscription.filter)
						throw error
					}
				}
				if (!subscriptions.size && !retiring.size) stopTimer()
				return { jsonrpc: '2.0', id, result: subscription !== undefined }
			}
			const kind = params[0]
			if (typeof kind !== 'string' || !VALID_SUBSCRIPTION_KINDS.has(kind)) return invalidParams
			if (params.length > (kind === 'logs' ? 2 : 1)) return invalidParams
			if (params.length === 2 && (params[1] === null || typeof params[1] !== 'object' || Array.isArray(params[1])))
				return invalidParams
			if (subscriptions.size + pendingActivations.length + retiring.size + installing >= maxSubscriptions)
				return {
					jsonrpc: '2.0',
					id,
					error: { code: -32005, message: `Subscription limit exceeded: at most ${maxSubscriptions} per connection` },
				}
			const subId = `0x${(++nextId).toString(16)}`
			installing++
			/** @type {SubscriptionEntry | null} */
			let entry
			try {
				entry = await install(kind, params[1])
			} finally {
				installing--
			}
			if (entry) pendingActivations.push([subId, entry])
			return { jsonrpc: '2.0', id, result: subId }
		} catch (error) {
			return toSubscriptionError(id, error)
		}
	}
	/** @param {unknown[]} batch @param {Array<[string, SubscriptionEntry]>} pendingActivations */
	const dispatchBatch = async (batch, pendingActivations) => {
		const responses = []
		/** @type {unknown[]} */
		let chunk = []
		const flushChunk = async () => {
			if (chunk.length === 0) return
			const native = await engine.rpc(JSON.stringify(chunk))
			chunk = []
			if (native !== null) {
				const parsed = JSON.parse(native)
				if (Array.isArray(parsed)) responses.push(...parsed)
				else responses.push(parsed)
			}
		}
		for (const item of batch) {
			if (isSubscriptionRequest(item)) {
				await flushChunk()
				responses.push(await dispatch(item, pendingActivations))
			} else {
				chunk.push(item)
			}
		}
		await flushChunk()
		return responses.length ? JSON.stringify(responses) : null
	}
	return {
		rpc: async (json) => {
			if (canSkipHostParse(json, maxBatchSize)) {
				const response = await engine.rpc(json)
				if (response !== null && !closed) send(response)
				return
			}
			let value
			try {
				value = JSON.parse(json)
			} catch {
				/* Forward parse errors to ZEVM. */
			}
			if (Array.isArray(value) && value.length > maxBatchSize) {
				if (!closed)
					send(
						JSON.stringify({
							jsonrpc: '2.0',
							id: null,
							error: { code: -32600, message: `Batch size exceeds limit of ${maxBatchSize}` },
						}),
					)
				return
			}
			/** @type {Array<[string, SubscriptionEntry]>} */
			const pendingActivations = []
			/** @type {string | null} */
			let response
			try {
				if (isSubscriptionRequest(value)) response = JSON.stringify(await dispatch(value, pendingActivations))
				else if (Array.isArray(value) && value.some(isSubscriptionRequest))
					response = await dispatchBatch(value, pendingActivations)
				else response = await engine.rpc(json)
			} catch (error) {
				for (const [, entry] of pendingActivations) {
					if (entry.filter) retiring.add(entry.filter)
				}
				if (retiring.size > 0) ensureTimer()
				throw error
			}
			if (response !== null && !closed) send(response)
			if (closed) {
				for (const [, entry] of pendingActivations) {
					if (entry.filter) retiring.add(entry.filter)
				}
				await drainRetiringFilters(engine, retiring)
				return
			}
			for (const [subId, entry] of pendingActivations) subscriptions.set(subId, entry)
			ensureTimer()
		},
		close: async () => {
			closed = true
			stopTimer()
			const active = Array.from(subscriptions.values())
			subscriptions.clear()
			for (const { filter } of active) {
				if (filter) retiring.add(filter)
			}
			for (const filter of [...retiring]) {
				retiring.delete(filter)
				try {
					await engine.request({ method: 'eth_uninstallFilter', params: [filter] })
				} catch {
					/* Best-effort native filter cleanup on close. */
				}
			}
		},
	}
}
