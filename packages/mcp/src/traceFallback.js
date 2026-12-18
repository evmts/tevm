import { diffAccountState } from './diffAccountState.js'
import { mineCall } from './mineCall.js'
import { readAccountState } from './readAccountState.js'
import { rpc } from './rpc.js'
import { withSnapshot } from './withSnapshot.js'

/**
 * Lists accounts and storage keys a call touches, including its sender and target.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {import('./mineCall.js').CallRequest} call - Call request.
 * @param {Record<string, string>} params - JSON-RPC call object.
 * @returns {Promise<Map<string, Set<string>>>} Lowercase addresses mapped to storage keys.
 */
const touchedState = async (client, call, params) => {
	const list = /** @type {{accessList?: Array<{address?: string, storageKeys?: string[]}>}} */ (
		await rpc(client, 'eth_createAccessList', [params, 'latest']).catch(() => ({}))
	)
	/** @type {Map<string, Set<string>>} */
	const touched = new Map([[call.from.toLowerCase(), new Set()]])
	if (call.to) touched.set(call.to.toLowerCase(), new Set())
	for (const entry of list.accessList ?? []) {
		if (!entry?.address) continue
		const keys = touched.get(entry.address.toLowerCase()) ?? new Set()
		for (const key of entry.storageKeys ?? []) keys.add(key)
		touched.set(entry.address.toLowerCase(), keys)
	}
	return touched
}

/**
 * Traces a call with a tracer that `debug_traceCall` lacks by mining it inside a reverted snapshot.
 * `callTracer` replays the mined transaction through `debug_traceTransaction`.
 * `prestateTracer` reads touched accounts before, and in `diffMode` after, execution.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {import('./mineCall.js').CallRequest} call - Call request with a resolved sender.
 * @param {{tracer: 'callTracer' | 'prestateTracer', diffMode: boolean, params: Record<string, string>}} options - Tracer and JSON-RPC call object.
 * @returns {Promise<{result: unknown, failed: boolean, returnData: string | undefined}>} The tracer-shaped result.
 *
 * @example
 * ```js
 * import { traceFallback } from './traceFallback.js'
 *
 * const { result } = await traceFallback(client, call, { tracer: 'callTracer', diffMode: false, params })
 * ```
 */
export const traceFallback = async (client, call, options) => {
	const touched = options.tracer === 'prestateTracer' ? await touchedState(client, call, options.params) : undefined
	const pre = touched ? await readAccountState(client, touched) : undefined
	if (options.tracer === 'prestateTracer' && !options.diffMode) {
		try {
			const returnData = /** @type {string} */ (await rpc(client, 'eth_call', [options.params, 'latest']))
			return { result: pre, failed: false, returnData }
		} catch (error) {
			const failure = /** @type {{data?: unknown}} */ (error ?? {})
			return { result: pre, failed: true, returnData: typeof failure.data === 'string' ? failure.data : undefined }
		}
	}
	return withSnapshot(client, async () => {
		await rpc(client, 'anvil_dropAllTransactions')
		const mined = await mineCall(client, call)
		const failed = mined.receipt.status !== '0x1'
		if (options.tracer === 'callTracer') {
			const result = await rpc(client, 'debug_traceTransaction', [
				mined.transactionHash,
				{ tracer: 'callTracer', tracerConfig: { withLog: true } },
			])
			return { result, failed, returnData: mined.returnData }
		}
		if (!touched || !pre) throw new Error('prestateTracer requires touched state')
		if (mined.receipt.contractAddress) {
			const created = mined.receipt.contractAddress.toLowerCase()
			if (!touched.has(created)) touched.set(created, new Set())
		}
		for (const log of mined.receipt.logs) {
			const addr = log.address.toLowerCase()
			if (!touched.has(addr)) touched.set(addr, new Set())
		}
		const post = await readAccountState(client, touched)
		return { result: diffAccountState(pre, post), failed, returnData: mined.returnData }
	})
}
