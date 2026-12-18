/** @typedef {{jsonrpc: '2.0'; id: unknown; method: 'eth_subscribe' | 'eth_unsubscribe'; params?: import('@tevm/node').JsonValue[]}} SubscriptionRequest */
/** @typedef {{kind: string; filter?: string; last?: string; pendingHashes?: import('@tevm/node').JsonValue[]}} SubscriptionEntry */

export const VALID_SUBSCRIPTION_KINDS = new Set(['newHeads', 'logs', 'newPendingTransactions', 'syncing'])

/** @param {unknown} value @returns {value is SubscriptionRequest} */
export const isSubscriptionRequest = (value) =>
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
export const isFilterNotFound = (error) => {
	const cause = /** @type {{shortMessage?: unknown; message?: unknown} | null} */ (error)
	return [cause?.shortMessage, cause?.message].some(
		(message) => typeof message === 'string' && /filter\b.*\bnot found/i.test(message),
	)
}

/** @param {unknown} error */
export const isEngineClosed = (error) =>
	error instanceof Error && /\bengine is closed\b|\bnode is closed\b/i.test(error.message)

/**
 * Ensure error `data` is safely JSON-serializable; omit unserializable values (BigInt/cycles).
 * @param {unknown} data
 * @returns {{ data?: unknown }}
 */
export const safeErrorData = (data) => {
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
export const toSubscriptionError = (id, error) => {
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
export const canSkipHostParse = (json, maxBatchSize) =>
	!Number.isFinite(maxBatchSize) &&
	!json.includes('eth_subscribe') &&
	!json.includes('eth_unsubscribe') &&
	!json.includes('\\u')

/**
 * Install the native filter backing one subscription; uninstalls immediately if the connection closed mid-call.
 * @param {Pick<import('@tevm/node').ZevmEngine, 'request'>} engine
 * @param {string} kind
 * @param {import('@tevm/node').JsonValue | undefined} criteria
 * @param {() => boolean} isClosed
 * @returns {Promise<SubscriptionEntry | null>}
 */
export const installSubscriptionFilter = async (engine, kind, criteria, isClosed) => {
	if (kind === 'syncing') {
		const last = JSON.stringify(await engine.request({ method: 'eth_syncing' }))
		return isClosed() ? null : { kind, last }
	}
	const method =
		kind === 'newHeads' ? 'eth_newBlockFilter' : kind === 'logs' ? 'eth_newFilter' : 'eth_newPendingTransactionFilter'
	const filter = /** @type {string} */ (
		await engine.request({ method, params: kind === 'logs' ? [criteria ?? {}] : [] })
	)
	if (isClosed()) {
		try {
			await engine.request({ method: 'eth_uninstallFilter', params: [filter] })
		} catch {
			/* Connection already closing. */
		}
		return null
	}
	return { kind, filter }
}

/**
 * Poll a single subscription entry and emit notifications while preserving `newHeads` ordering.
 * @param {Pick<import('@tevm/node').ZevmEngine, 'request'>} engine
 * @param {string} id
 * @param {SubscriptionEntry} subscription
 * @param {{ syncCache: { loaded: boolean; result?: import('@tevm/node').JsonValue; state?: string }; isActive: (id: string) => boolean; notify: (id: string, result: import('@tevm/node').JsonValue) => void }} ctx
 */
export const pollOneSubscription = async (engine, id, subscription, ctx) => {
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
export const drainRetiringFilters = async (engine, retiring) => {
	for (const filter of [...retiring]) {
		try {
			await engine.request({ method: 'eth_uninstallFilter', params: [filter] })
			retiring.delete(filter)
		} catch (error) {
			if (isFilterNotFound(error) || isEngineClosed(error)) retiring.delete(filter)
		}
	}
}
