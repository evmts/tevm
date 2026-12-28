import { openReplayEngine } from './openReplayEngine.js'
import { prefetchState } from './prefetchState.js'
import { startTransaction } from './startTransaction.js'

const WORKERS = 8

/** @typedef {Record<string, {balance?: string, storage?: Record<string, string>}>} AccountMap */
/** @typedef {{transaction: import('./types.js').ReplayTransaction}} Candidate */

/**
 * Names the state in a tracer result. Only the sender's ETH balance counts: most transactions change some other
 * balance, and few contracts read one.
 * @param {AccountMap} accounts
 * @param {import('viem').Address} sender
 */
const keysOf = (accounts, sender) =>
	Object.entries(accounts).flatMap(([address, { balance, storage }]) => [
		...Object.keys(storage ?? {}).map((slot) => `${address}:${slot}`.toLowerCase()),
		...(balance !== undefined && address.toLowerCase() === sender.toLowerCase()
			? [`${address}:balance`.toLowerCase()]
			: []),
	])

/**
 * Finds the earlier transactions in a block that a transaction depends on. Each one runs alone on the parent state
 * to see what it reads and writes. A transaction is kept when it writes something that the target reads, or
 * that another kept transaction reads.
 *
 * These runs also fill the shared read cache, so the ordered run that follows waits for few network reads.
 *
 * @param {import('./loadTransactionCase.js').ReplayCase} replayCase - Case with a cached reader.
 * @param {WebAssembly.Module} wasm - Engine module.
 * @param {ReadonlyArray<Candidate>} candidates - Earlier transactions in block order.
 * @param {AbortSignal} [signal] - Stops the search early. Unexamined candidates are dropped.
 * @returns {Promise<Candidate[]>} Dependencies in block order.
 *
 * @example
 * ```js
 * import { selectDependencies } from './selectDependencies.js'
 *
 * const needed = await selectDependencies(replayCase, wasm, candidates)
 * ```
 */
export const selectDependencies = async (replayCase, wasm, candidates, signal) => {
	/** @type {Map<import('./types.js').ReplayTransaction, {reads: string[], writes: string[]}>} */
	const effects = new Map()
	const queue = [replayCase.transaction, ...candidates.map((candidate) => candidate.transaction)]
	const { from } = replayCase.transaction
	await prefetchState(replayCase, queue)
	const work = async () => {
		const engine = await openReplayEngine({ ...replayCase, earlier: candidates }, wasm)
		try {
			for (let next = queue.shift(); next && !signal?.aborted; next = queue.shift()) {
				const { call } = await startTransaction(engine, next)
				/** @param {boolean} diffMode */
				const trace = (diffMode) =>
					engine.request('debug_traceCall', [call, 'latest', { tracer: 'prestateTracer', tracerConfig: { diffMode } }])
				try {
					const touched = await trace(false)
					const { pre, post } = await trace(true)
					effects.set(next, { reads: keysOf(touched, from), writes: [...keysOf(pre, from), ...keysOf(post, from)] })
				} catch {
					// This transaction is invalid on the parent state alone. A dependency on it stays unknown.
				}
			}
		} finally {
			engine.close()
		}
	}
	try {
		await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, work))
	} finally {
		// Parallel reads can hit a rate limit. The ordered run reads those values again.
		replayCase.reader.forgetFailures()
	}
	const needed = new Set(effects.get(replayCase.transaction)?.reads)
	return candidates
		.toReversed()
		.filter(({ transaction }) => {
			const effect = effects.get(transaction)
			if (!effect?.writes.some((key) => needed.has(key))) return false
			for (const key of effect.reads) needed.add(key)
			return true
		})
		.toReversed()
}
