import { applyTransaction } from './applyTransaction.js'
import { compareWithReceipt } from './compareWithReceipt.js'
import { loadEngineWasm } from './loadEngineWasm.js'
import { openReplayEngine } from './openReplayEngine.js'
import { prefetchState } from './prefetchState.js'
import { selectDependencies } from './selectDependencies.js'
import { traceTransaction } from './traceTransaction.js'

/** Candidates to examine, and transactions to replay in order. */
const MAX_CANDIDATES = 150
const MAX_EARLIER = 40
/** Up to this many are replayed without checking whether they matter. */
const SMALL = 3
const RANK = { exact: 3, unverified: 2, outcome: 1, diverged: 0 }

/** @param {import('./types.js').CallFrame} frame @returns {string[]} */
const addressesIn = (frame) => [
	frame.from.toLowerCase(),
	...(frame.to ? [frame.to.toLowerCase()] : []),
	...(frame.calls ?? []).flatMap(addressesIn),
]

/** @param {import('./types.js').ReplayTransaction} transaction */
const addressesOf = ({ from, to }) => [from, ...(to ? [to] : [])].map((address) => address.toLowerCase())

/**
 * @typedef {{
 *   engine: Awaited<ReturnType<typeof openReplayEngine>>,
 *   hardfork: string,
 *   frame: import('./types.js').CallFrame,
 *   outcome: import('./types.js').ReplayOutcome,
 *   match: ReturnType<typeof compareWithReceipt>,
 *   earlierReplayed: number,
 *   incomplete?: boolean
 * }} ReconciledRun
 */

/**
 * Runs a case and compares it with the receipt. A mismatch usually means that an earlier transaction in the block
 * changed the state, so the case is run again after the earlier transactions with the same sender or target, and then after
 * those that wrote state it reads. Chains
 * without a known fork schedule then try their alternate forks. The closest run is returned with its engine open.
 *
 * @param {import('./loadTransactionCase.js').ReplayCase} replayCase - Loaded case.
 * @param {AbortSignal} [signal] - Time budget. When it ends, the best completed run is returned.
 * @returns {Promise<ReconciledRun>} The caller must close `engine`.
 * @throws {import('./ReplayStateError.js').ReplayStateError} When upstream state was unavailable.
 *
 * @example
 * ```js
 * import { reconcileCase } from './reconcileCase.js'
 *
 * const run = await reconcileCase(replayCase)
 * run.engine.close()
 * ```
 */
export const reconcileCase = async (replayCase, signal) => {
	const wasm = await loadEngineWasm()
	/** @param {string} hardfork @param {Array<{transaction: import('./types.js').ReplayTransaction}>} earlier @returns {Promise<ReconciledRun>} */
	const attempt = async (hardfork, earlier) => {
		/** @type {ReconciledRun['engine'] | undefined} */
		let engine
		try {
			engine = await openReplayEngine({ ...replayCase, hardfork, earlier }, wasm)
			for (const { transaction } of earlier) {
				if (signal?.aborted) throw new Error('The time budget ran out.')
				await applyTransaction(engine, transaction)
				replayCase.reader.assertComplete()
			}
			const traced = await traceTransaction(engine, replayCase.transaction)
			replayCase.reader.assertComplete()
			const match = compareWithReceipt(traced.outcome, replayCase.receipt)
			return { engine, hardfork, ...traced, match, earlierReplayed: earlier.length }
		} catch (error) {
			engine?.close()
			// A failed read surfaces as an engine error. Report the read, not its symptom.
			replayCase.reader.assertComplete()
			throw error
		}
	}
	await prefetchState(replayCase, [replayCase.transaction])
	let best = await attempt(replayCase.hardfork, [])
	let incomplete = false
	let reason = 'the block could not be loaded'
	/** @param {() => Promise<ReconciledRun>} next */
	const improve = async (next) => {
		if (best.match.level === 'exact' || best.match.level === 'unverified' || signal?.aborted) return
		try {
			const candidate = await next()
			const [loser, winner] =
				RANK[candidate.match.level] > RANK[best.match.level] ? [best, candidate] : [candidate, best]
			loser.engine.close()
			best = winner
		} catch (error) {
			// The better-informed run could not finish. The completed run stands, with its mismatch reported.
			incomplete = true
			reason = error instanceof Error ? error.message : String(error)
			replayCase.reader.forgetFailures()
		}
	}
	const { loadEarlier } = replayCase
	/** @type {Array<{transaction: import('./types.js').ReplayTransaction}>} */
	let earlier = []
	if (loadEarlier && best.match.level !== 'exact') {
		const all = await loadEarlier().catch(() => [])
		if (all.length === 0) incomplete = true
		/** @param {string[]} addresses */
		const loadRelated = (addresses) => {
			const touched = new Set(addresses)
			const related = all.filter((item) => [...item.addresses].some((address) => touched.has(address)))
			return Promise.all(related.slice(-MAX_CANDIDATES).map(async (item) => ({ transaction: await item.load() })))
		}
		/** @param {typeof earlier} selected */
		const replay = async (selected) => {
			const run = await attempt(replayCase.hardfork, selected.slice(-MAX_EARLIER))
			earlier = selected.slice(-MAX_EARLIER)
			return run
		}
		// Transactions with the same sender or target are few and usually decisive. The wider set can be large, so only
		// the ones that write state this transaction reads are replayed.
		await improve(async () => {
			const close = await loadRelated(addressesOf(replayCase.transaction))
			return replay(close.length > SMALL ? await selectDependencies(replayCase, wasm, close, signal) : close)
		})
		await improve(async () =>
			replay(await selectDependencies(replayCase, wasm, await loadRelated(addressesIn(best.frame)), signal)),
		)
	}
	for (const hardfork of replayCase.alternates) await improve(() => attempt(hardfork, earlier))
	if (incomplete && best.match.level !== 'exact')
		replayCase.warnings.push(`Earlier transactions in the block could not all be replayed: ${reason}`)
	return { ...best, incomplete }
}
