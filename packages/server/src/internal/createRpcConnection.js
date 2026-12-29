import { getMaxSubscriptions } from './getMaxSubscriptions.js'
import { parseLossless } from './parseLossless.js'
import {
	canSkipHostParse,
	drainRetiringFilters,
	installSubscriptionFilter,
	isEngineClosed,
	isFilterNotFound,
	isSubscriptionRequest,
	pollOneSubscription,
	toSubscriptionError,
	VALID_SUBSCRIPTION_KINDS,
} from './subscriptionHelpers.js'
import { validateServerLimit } from './validateLimit.js'

/** @typedef {import('./subscriptionHelpers.js').SubscriptionRequest} SubscriptionRequest */
/** @typedef {import('./subscriptionHelpers.js').SubscriptionEntry} SubscriptionEntry */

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
					if (isFilterNotFound(error)) subscriptions.delete(id)
				}
			}
			if (!closed && retiring.size > 0) await drainRetiringFilters(engine, retiring)
			if (!subscriptions.size && !retiring.size) stopTimer()
		} finally {
			polling = false
		}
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
				entry = await installSubscriptionFilter(engine, kind, params[1], () => closed)
			} finally {
				installing--
			}
			if (entry) pendingActivations.push([subId, entry])
			return { jsonrpc: '2.0', id, result: subId }
		} catch (error) {
			return toSubscriptionError(id, error)
		}
	}
	/** @param {unknown[]} batch @param {unknown[]} nativeBatch @param {Array<[string, SubscriptionEntry]>} pendingActivations */
	const dispatchBatch = async (batch, nativeBatch, pendingActivations) => {
		const responses = []
		/** @type {unknown[]} */
		let chunk = []
		const flushChunk = async () => {
			if (chunk.length === 0) return
			const native = await engine.rpc(JSON.stringify(chunk))
			chunk = []
			if (native !== null) {
				const parsed = parseLossless(native)
				if (Array.isArray(parsed)) responses.push(...parsed)
				else responses.push(parsed)
			}
		}
		for (const [index, item] of batch.entries()) {
			if (isSubscriptionRequest(item)) {
				await flushChunk()
				responses.push(await dispatch(item, pendingActivations))
			} else {
				chunk.push(nativeBatch[index])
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
					response = await dispatchBatch(value, /** @type {unknown[]} */ (parseLossless(json)), pendingActivations)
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
