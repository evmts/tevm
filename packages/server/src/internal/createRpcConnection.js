import { getMaxSubscriptions } from './getMaxSubscriptions.js'

/** @typedef {{hashes: string[]; index: number; attempts: number}} HeadBatch */

/** @typedef {{jsonrpc: '2.0'; id: unknown; method: 'eth_subscribe' | 'eth_unsubscribe'; params?: import('@tevm/node').JsonValue[]}} SubscriptionRequest */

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

/**
 * Connection-scoped subscriptions backed by native filters. The host only
 * delivers events; ZEVM selects and stores logs, blocks and pending transactions.
 * @param {Pick<import('@tevm/node').ZevmEngine, 'request' | 'rpc'>} engine
 * @param {(json: string) => void} send
 * @param {{maxSubscriptions?: number}} [options] `maxSubscriptions` caps live subscriptions on this
 * connection (default 256). An `eth_subscribe` over the cap fails with JSON-RPC error -32005.
 * @returns {{rpc: (json: string) => Promise<void>; close: () => Promise<void>}}
 */
export function createRpcConnection(engine, send, options = {}) {
	const maxSubscriptions = getMaxSubscriptions(options.maxSubscriptions)
	// Subscriptions whose filter is still being installed. They count toward the cap.
	let installing = 0
	/** @type {Map<string, {kind: string; filter?: string; last?: string; heads?: HeadBatch}>} */
	const subscriptions = new Map()
	// A terminal header error stops delivery immediately. Keep ownership of its
	// native filter through an in-flight uninstall and retry failures on close.
	/** @type {Map<string, Promise<boolean>>} */
	const retiring = new Map()
	let nextId = 0
	let closed = false
	let polling = false
	/** @type {ReturnType<typeof setInterval> | undefined} */
	let timer

	/** @param {string} id @param {import('@tevm/node').JsonValue} result */
	const notify = (id, result) => {
		if (!closed && subscriptions.has(id))
			send(JSON.stringify({ jsonrpc: '2.0', method: 'eth_subscription', params: { subscription: id, result } }))
	}
	/** @param {string} id @param {string} filter @param {HeadBatch} batch */
	const pollHeads = async (id, filter, batch) => {
		// Reading filter changes advances the entire native cursor. Keep the current
		// batch until all its headers have been delivered in order.
		if (batch.index === batch.hashes.length) {
			batch.hashes = /** @type {string[]} */ (
				await engine.request({ method: 'eth_getFilterChanges', params: [filter] })
			)
			batch.index = 0
		}
		while (subscriptions.has(id) && batch.index < batch.hashes.length) {
			const blockHash = /** @type {string} */ (batch.hashes[batch.index])
			let header
			try {
				header = await engine.request({ method: 'eth_getBlockByHash', params: [blockHash, false] })
			} catch {
				header = null
			}
			if (!subscriptions.has(id)) return
			if (header === null) {
				if (++batch.attempts < 3) return
				subscriptions.delete(id)
				if (!subscriptions.size) stopTimer()
				const error = {
					code: -32000,
					message: 'Unable to resolve newHeads block after 3 attempts',
					data: { blockHash },
				}
				const cleanup = Promise.resolve()
					.then(() => engine.request({ method: 'eth_uninstallFilter', params: [filter] }))
					.then(() => true, isFilterNotFound)
				retiring.set(filter, cleanup)
				try {
					send(JSON.stringify({ jsonrpc: '2.0', method: 'eth_subscription', params: { subscription: id, error } }))
				} finally {
					if (await cleanup) retiring.delete(filter)
				}
				return
			}
			notify(id, header)
			batch.index++
			batch.attempts = 0
		}
	}
	const poll = async () => {
		if (polling || closed) return
		polling = true
		try {
			for (const [id, subscription] of subscriptions) {
				try {
					if (subscription.kind === 'syncing') {
						const result = await engine.request({ method: 'eth_syncing' })
						const state = JSON.stringify(result)
						if (state !== subscription.last) {
							subscription.last = state
							notify(id, result)
						}
						continue
					}
					if (subscription.heads && subscription.filter) {
						await pollHeads(id, subscription.filter, subscription.heads)
						continue
					}
					const changes = /** @type {import('@tevm/node').JsonValue[]} */ (
						await engine.request({ method: 'eth_getFilterChanges', params: [subscription.filter ?? ''] })
					)
					for (const change of changes) notify(id, change)
				} catch (error) {
					// A failed filter must not prevent polling the remaining subscriptions. A filter the
					// backend no longer knows can never recover, so its subscription is dropped.
					if (isFilterNotFound(error)) {
						subscriptions.delete(id)
						if (!subscriptions.size) stopTimer()
					}
				}
			}
		} finally {
			polling = false
		}
	}
	const stopTimer = () => {
		clearInterval(timer)
		timer = undefined
	}
	/**
	 * Install the native filter (or syncing baseline) behind subscription `id`.
	 * @param {string} kind @param {string} id @param {import('@tevm/node').JsonValue | undefined} criteria
	 */
	const install = async (kind, id, criteria) => {
		if (kind === 'syncing') {
			const last = JSON.stringify(await engine.request({ method: 'eth_syncing' }))
			if (!closed) subscriptions.set(id, { kind, last })
			return
		}
		const method =
			kind === 'newHeads' ? 'eth_newBlockFilter' : kind === 'logs' ? 'eth_newFilter' : 'eth_newPendingTransactionFilter'
		const filter = /** @type {string} */ (
			await engine.request({ method, params: kind === 'logs' ? [criteria ?? {}] : [] })
		)
		if (closed) await engine.request({ method: 'eth_uninstallFilter', params: [filter] })
		else if (kind === 'newHeads') subscriptions.set(id, { kind, filter, heads: { hashes: [], index: 0, attempts: 0 } })
		else subscriptions.set(id, { kind, filter })
	}
	/** @param {SubscriptionRequest} request */
	const dispatch = async (request) => {
		const { id, params } = request
		if (id !== null && typeof id !== 'string' && typeof id !== 'number')
			return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
		const invalidParams = { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params' } }
		if (!Array.isArray(params)) return invalidParams
		try {
			if (request.method === 'eth_unsubscribe') {
				if (params.length !== 1 || typeof params[0] !== 'string') return invalidParams
				const subscription = subscriptions.get(params[0])
				subscriptions.delete(params[0])
				if (!subscriptions.size) stopTimer()
				if (subscription?.filter) await engine.request({ method: 'eth_uninstallFilter', params: [subscription.filter] })
				return { jsonrpc: '2.0', id, result: subscription !== undefined }
			}
			const kind = params[0]
			if (typeof kind !== 'string' || !['newHeads', 'logs', 'newPendingTransactions', 'syncing'].includes(kind))
				return invalidParams
			if (params.length > (kind === 'logs' ? 2 : 1)) return invalidParams
			if (params.length === 2 && (params[1] === null || typeof params[1] !== 'object' || Array.isArray(params[1])))
				return invalidParams

			if (subscriptions.size + retiring.size + installing >= maxSubscriptions)
				return {
					jsonrpc: '2.0',
					id,
					error: { code: -32005, message: `Subscription limit exceeded: at most ${maxSubscriptions} per connection` },
				}
			const result = `0x${(++nextId).toString(16)}`
			installing++
			try {
				await install(kind, result, params[1])
			} finally {
				installing--
			}
			if (!closed && !timer && subscriptions.size) {
				timer = setInterval(poll, 50)
				timer.unref()
			}
			return { jsonrpc: '2.0', id, result }
		} catch (error) {
			const cause = /** @type {{code?: number; shortMessage?: string; message?: string; data?: unknown} | null} */ (
				error
			)
			return {
				jsonrpc: '2.0',
				id,
				error: {
					code: Number.isInteger(cause?.code) ? cause?.code : -32603,
					message: cause?.shortMessage ?? cause?.message ?? 'Internal error',
					...(cause?.data === undefined ? {} : { data: cause.data }),
				},
			}
		}
	}
	return {
		rpc: async (json) => {
			let value
			try {
				value = JSON.parse(json)
			} catch {
				/* Forward parse errors to ZEVM. */
			}
			let response
			if (isSubscriptionRequest(value)) response = JSON.stringify(await dispatch(value))
			else if (Array.isArray(value) && value.some(isSubscriptionRequest)) {
				const responses = []
				for (const item of value) {
					if (isSubscriptionRequest(item)) responses.push(await dispatch(item))
					else {
						// Keep native batch-member validation, including invalid nested arrays and notifications.
						const native = await engine.rpc(JSON.stringify([item]))
						if (native !== null) responses.push(...JSON.parse(native))
					}
				}
				response = responses.length ? JSON.stringify(responses) : null
			} else response = await engine.rpc(json)
			if (response !== null && !closed) send(response)
		},
		close: async () => {
			closed = true
			stopTimer()
			const active = Array.from(subscriptions.values())
			subscriptions.clear()
			const pending = Array.from(retiring)
			retiring.clear()
			for (const [filter, cleanup] of pending) {
				if (!(await cleanup)) await engine.request({ method: 'eth_uninstallFilter', params: [filter] }).catch(() => {})
			}
			for (const { filter } of active) {
				if (filter) await engine.request({ method: 'eth_uninstallFilter', params: [filter] }).catch(() => {})
			}
		},
	}
}
