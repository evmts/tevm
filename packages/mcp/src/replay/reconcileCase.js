import { applyTransaction } from './applyTransaction.js'
import { chainGas } from './chainGas.js'
import { compareWithReceipt } from './compareWithReceipt.js'
import { findNativeContract } from './findNativeContract.js'
import { loadEngineWasm } from './loadEngineWasm.js'
import { openReplayEngine } from './openReplayEngine.js'
import { prefetchState } from './prefetchState.js'
import { resolveAuthorization } from './resolveAuthorization.js'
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

/** @param {import('./types.js').MinedTransaction} transaction */
const addressesOf = ({ from, to }) => [from, ...(to ? [to] : [])].map((address) => address.toLowerCase())

/**
 * @typedef {{
 *   reader: import('./loadTransactionCase.js').ReplayCase['reader'],
 *   engine: Awaited<ReturnType<typeof openReplayEngine>>,
 *   hardfork: string,
 *   frame: import('./types.js').CallFrame,
 *   outcome: import('./types.js').ReplayOutcome,
 *   transaction: import('./types.js').ReplayTransaction,
 *   added: bigint,
 *   match: ReturnType<typeof compareWithReceipt>,
 *   native?: import('viem').Address | undefined,
 *   earlierReplayed: number,
 *   stateSource?: 'parentBlock' | 'endpointTrace',
 *   incomplete?: boolean
 * }} ReconciledRun
 */

/**
 * Compares two runs of the same transaction. When both end like the receipt, the one with the closer gas wins.
 * @param {ReconciledRun} candidate @param {ReconciledRun} best @param {{gasUsed: string} | undefined} receipt
 */
const isCloserRun = (candidate, best, receipt) => {
	const [next, known] = [RANK[candidate.match.level], RANK[best.match.level]]
	if (next !== known || candidate.match.level !== 'outcome' || !receipt) return next > known
	/** @param {ReconciledRun} run */
	const distance = ({ outcome, added }) => {
		const difference = BigInt(outcome.gasUsed) + added - BigInt(receipt.gasUsed)
		return difference < 0n ? -difference : difference
	}
	return distance(candidate) < distance(best)
}

/** An endpoint that traces slowly must not hold up the state reads that work everywhere. */
const TRACE_WAIT_MS = 6_000

/** @template T @param {Promise<T>} pending @returns {Promise<T | undefined>} */
const soon = (pending) => {
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer
	const late = new Promise((resolve) => {
		timer = setTimeout(resolve, TRACE_WAIT_MS)
	})
	return Promise.race([pending, /** @type {Promise<undefined>} */ (late)]).finally(() => clearTimeout(timer))
}

/**
 * Runs a case and compares it with the receipt.
 *
 * The first run uses the exact state from the endpoint's own trace, which needs one request. Without a usable trace, the
 * case runs on the state before the block. A mismatch then usually means that an earlier transaction in the block changed
 * the state, so the case is run again after the earlier transactions with the same sender or target, and then after those
 * that wrote state it reads. Chains without a known fork schedule also try their alternate forks. The closest run is
 * returned with its engine open.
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
	const { hardfork: likely, alternates, loadEarlier } = replayCase
	/** @typedef {Array<{transaction: import('./types.js').MinedTransaction}>} Earlier */
	/** @param {ReconciledRun['reader']} reader @param {string} hardfork @param {Earlier} [earlier] @returns {Promise<ReconciledRun>} */
	const attempt = async (reader, hardfork, earlier = []) => {
		/** @type {ReconciledRun['engine'] | undefined} */
		let engine
		try {
			engine = await openReplayEngine({ ...replayCase, reader, hardfork, earlier }, wasm)
			for (const { transaction } of earlier) {
				if (signal?.aborted) throw new Error('The time budget ran out.')
				await applyTransaction(engine, await resolveAuthorization(engine, transaction))
				reader.assertComplete()
			}
			const transaction = await resolveAuthorization(engine, replayCase.transaction)
			const traced = await traceTransaction(engine, transaction)
			const added = await chainGas(engine, replayCase, transaction, traced.outcome)
			const native = await findNativeContract(engine, traced.frame, replayCase.block.height !== undefined)
			reader.assertComplete()
			return {
				...{ engine, reader, hardfork, ...traced, transaction, added, native },
				match: compareWithReceipt(traced.outcome, replayCase.receipt, added),
				earlierReplayed: earlier.length,
			}
		} catch (error) {
			engine?.close()
			// A failed read surfaces as an engine error. Report the read, not its symptom.
			reader.assertComplete()
			throw error
		}
	}
	/** @type {ReconciledRun | undefined} */
	let best
	/** @type {unknown} */
	let failure
	/** Whether the last failure left earlier transactions out. */
	let isSearching = false
	/** A better run is impossible: it matches, there is nothing to match, or the engine lacks a contract. */
	const settled = () => best && (['exact', 'unverified'].includes(best.match.level) || best.native !== undefined)
	/** Keeps the closer of two runs. A run that cannot finish leaves the completed one in place. @param {() => Promise<ReconciledRun>} next */
	const improve = async (next) => {
		if (settled()) return
		try {
			if (signal?.aborted && best) throw new Error('The time budget ran out.')
			const candidate = await next()
			const isCloser = !best || isCloserRun(candidate, best, replayCase.receipt)
			const loser = isCloser ? best : candidate
			loser?.engine.close()
			if (isCloser) best = candidate
		} catch (error) {
			failure = error
		}
	}

	const traced = replayCase.loadTraced && (await soon(replayCase.loadTraced()))
	if (traced) for (const hardfork of [likely, ...alternates]) await improve(() => attempt(traced, hardfork))
	// With the exact state, a run that ends the same way differs only in the chain's own prices, not in its state.
	if (!settled() && best?.match.level !== 'outcome') {
		const { reader } = replayCase
		failure = undefined
		await prefetchState(replayCase, [replayCase.transaction])
		await improve(() => attempt(reader, likely))
		if (!best) throw failure
		/** @type {Earlier} */
		let earlier = []
		if (loadEarlier && !settled()) {
			isSearching = true
			const all = await loadEarlier().catch((error) => {
				failure = error
				return []
			})
			/** @param {string[]} addresses */
			const loadRelated = (addresses) => {
				const touched = new Set(addresses)
				const related = all.filter((item) => [...item.addresses].some((address) => touched.has(address)))
				return Promise.all(related.slice(-MAX_CANDIDATES).map(async (item) => ({ transaction: await item.load() })))
			}
			/** @param {Earlier} selected */
			const replay = async (selected) => {
				reader.forgetFailures()
				const run = await attempt(reader, likely, selected.slice(-MAX_EARLIER))
				earlier = selected.slice(-MAX_EARLIER)
				return run
			}
			// Transactions with the same sender or target are few and usually decisive. The wider set can be large, so only
			// the ones that write state this transaction reads are replayed.
			const called = addressesIn(best.frame)
			await improve(async () => {
				const close = await loadRelated(addressesOf(replayCase.transaction))
				return replay(close.length > SMALL ? await selectDependencies(replayCase, wasm, close, called, signal) : close)
			})
			const reached = addressesIn(best.frame)
			await improve(async () =>
				replay(await selectDependencies(replayCase, wasm, await loadRelated(reached), reached, signal)),
			)
		}
		for (const hardfork of alternates) await improve(() => attempt(reader, hardfork, earlier))
	}
	if (!best) throw failure
	if (failure && !settled()) {
		const reason = failure instanceof Error ? failure.message : String(failure)
		const what = isSearching ? 'Earlier transactions in the block' : 'The transaction on the state before the block'
		replayCase.warnings.push(`${what} could not ${isSearching ? 'all ' : ''}be replayed: ${reason}`)
	}
	return {
		...best,
		stateSource: best.reader === traced ? 'endpointTrace' : 'parentBlock',
		incomplete: isSearching && failure !== undefined,
	}
}
