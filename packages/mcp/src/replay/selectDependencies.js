import { openReplayEngine } from './openReplayEngine.js'
import { prefetchState } from './prefetchState.js'
import { resolveAuthorization } from './resolveAuthorization.js'
import { startTransaction } from './startTransaction.js'

const WORKERS = 8

/** @typedef {Record<string, {balance?: string, nonce?: number, code?: string, storage?: Record<string, string>}>} AccountMap */
/** @typedef {import('./types.js').MinedTransaction} Mined */
/** @typedef {{transaction: Mined}} Candidate */

/** @param {Mined} transaction */
const signersOf = ({ signed }) => (signed?.entries ?? []).map((entry) => entry.signer)

/** @param {string[]} keys */
const lower = (keys) => keys.map((key) => key.toLowerCase())

/** @param {AccountMap} accounts */
const slotsOf = (accounts) =>
	Object.entries(accounts).flatMap(([address, { storage = {} }]) =>
		Object.keys(storage).map((slot) => `${address}:${slot}`),
	)

/**
 * Tells how the code of an account can change. A transaction can create a contract at an address without code. Other
 * code changes only through an authorization.
 * @param {string} code
 */
const codeField = (code) => (code === '0x' || code === '' ? 'creation' : 'code')

/**
 * Names the state that a transaction reads. Only the sender's ETH balance counts: most transactions change some other
 * balance, and few contracts read one.
 * @param {Mined} transaction @param {AccountMap} touched @param {string} sender
 */
const readsOf = (transaction, touched, sender) =>
	lower([
		...slotsOf(touched),
		...Object.entries(touched)
			.map(([address, { code = '0x' }]) => ({ address, field: codeField(code) }))
			// A sender without code is in every trace, and nobody can create a contract at its address.
			.filter(({ address, field }) => field === 'code' || address.toLowerCase() !== transaction.from.toLowerCase())
			.map(({ address, field }) => `${address}:${field}`),
		...signersOf(transaction).flatMap((signer) => [`${signer}:code`, `${signer}:nonce`]),
		`${sender}:balance`,
	])

/**
 * Names the accounts that a transaction calls although they do not exist yet. The tracer leaves them out.
 * @param {AccountMap} touched @param {ReadonlyArray<string>} called
 */
const missingFrom = (touched, called) => {
	const known = new Set(lower(Object.keys(touched)))
	return called.filter((address) => !known.has(address)).map((address) => `${address}:creation`)
}

/**
 * Names the state that a transaction writes. Its authorizations set code before it runs, so the tracer does not see them.
 * @param {Mined} transaction @param {{pre: AccountMap, post: AccountMap}} diff
 */
const writesOf = (transaction, { pre, post }) =>
	lower([
		...slotsOf(pre),
		...slotsOf(post),
		...Object.entries(post).flatMap(([address, { balance, code }]) => [
			...(balance === undefined ? [] : [`${address}:balance`]),
			...(code === undefined ? [] : [`${address}:code`, `${address}:creation`]),
		]),
		`${transaction.from}:nonce`,
		...signersOf(transaction).flatMap((signer) => [`${signer}:code`, `${signer}:creation`, `${signer}:nonce`]),
	])

/**
 * Names the state that a transaction can write, from the endpoint's access list.
 * @param {Mined} transaction
 * @param {Awaited<ReturnType<import('./loadTransactionCase.js').ReplayCase['accessList']>>} list
 */
const touchedBy = (transaction, list) => {
	const { from, to } = transaction
	const addresses = [from, ...(to ? [to] : []), ...signersOf(transaction), ...list.map(({ address }) => address)]
	return new Set(
		lower([
			...addresses.flatMap((address) => [`${address}:balance`, `${address}:creation`]),
			`${from}:nonce`,
			...signersOf(transaction).flatMap((signer) => [`${signer}:code`, `${signer}:nonce`]),
			...list.flatMap(({ address, storageKeys }) => storageKeys.map((slot) => `${address}:${slot}`)),
		]),
	)
}

/**
 * Finds the earlier transactions in a block that a transaction depends on. The endpoint's access lists show which ones
 * touch the same state. Each of those runs alone on the parent state to see what it reads and writes. A transaction is
 * kept when it writes something that the target reads, or that another kept transaction reads.
 *
 * These runs also fill the shared read cache, so the ordered run that follows waits for few network reads.
 *
 * @param {import('./loadTransactionCase.js').ReplayCase} replayCase - Case with a cached reader.
 * @param {WebAssembly.Module} wasm - Engine module.
 * @param {ReadonlyArray<Candidate>} candidates - Earlier transactions in block order.
 * @param {ReadonlyArray<string>} called - Accounts that the target calls. The tracer leaves out those that do not exist yet.
 * @param {AbortSignal} [signal] - Time budget.
 * @returns {Promise<Candidate[]>} Dependencies in block order.
 * @throws {Error} When the time budget ends first. A partial answer would look complete.
 *
 * @example
 * ```js
 * import { selectDependencies } from './selectDependencies.js'
 *
 * const needed = await selectDependencies(replayCase, wasm, candidates, [])
 * ```
 */
export const selectDependencies = async (replayCase, wasm, candidates, called, signal) => {
	/** @type {Map<Mined, {reads: string[], writes: string[]}>} */
	const effects = new Map()
	const { transaction: target, reader } = replayCase
	const assertInTime = () => {
		if (signal?.aborted) throw new Error('The time budget ran out.')
	}
	/** @param {ReadonlyArray<Mined>} transactions */
	const examine = async (transactions) => {
		const queue = [...transactions]
		await prefetchState(replayCase, queue)
		const work = async () => {
			const engine = await openReplayEngine({ ...replayCase, earlier: candidates }, wasm)
			try {
				for (let next = queue.shift(); next && !signal?.aborted; next = queue.shift()) {
					// Authorizations change accounts, and the next transaction must not see them.
					const snapshot = next.signed && (await engine.request('evm_snapshot', []))
					try {
						const { call } = await startTransaction(engine, await resolveAuthorization(engine, next))
						/** @param {boolean} diffMode */
						const trace = (diffMode) =>
							engine.request('debug_traceCall', [
								call,
								'latest',
								{ tracer: 'prestateTracer', tracerConfig: { diffMode } },
							])
						const touched = await trace(false)
						const reads = readsOf(next, touched, target.from)
						if (next === target) reads.push(...missingFrom(touched, called))
						effects.set(next, { reads, writes: writesOf(next, await trace(true)) })
					} catch {
						// This transaction is invalid on the parent state alone. A dependency on it stays unknown.
						effects.set(next, { reads: [], writes: [] })
					}
					if (snapshot) await engine.request('evm_revert', [snapshot])
				}
			} finally {
				engine.close()
			}
		}
		try {
			await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, work))
		} finally {
			// Parallel reads can hit a rate limit. The ordered run reads those values again.
			reader.forgetFailures()
		}
		assertInTime()
	}
	/** Walks back from the target, so a kept transaction adds what it reads. */
	const select = () => {
		const needed = new Set(effects.get(target)?.reads)
		const kept = candidates.toReversed().filter(({ transaction }) => {
			const effect = effects.get(transaction)
			if (!effect?.writes.some((key) => needed.has(key))) return false
			for (const key of effect.reads) needed.add(key)
			return true
		})
		return { needed, kept: kept.toReversed() }
	}
	/** @type {Map<Mined, Set<string>>} */
	const touched = new Map()
	await Promise.all([
		examine([target]),
		...candidates.map(async ({ transaction }) => {
			const list = await replayCase.accessList(transaction).catch(() => undefined)
			if (list) touched.set(transaction, touchedBy(transaction, list))
		}),
	])
	for (;;) {
		assertInTime()
		const { needed, kept } = select()
		const next = candidates.flatMap(({ transaction }) => {
			if (effects.has(transaction)) return []
			const keys = touched.get(transaction)
			// Without a list, only a run shows what the transaction writes.
			return !keys || [...keys].some((key) => needed.has(key)) ? [transaction] : []
		})
		if (next.length === 0) return kept
		await examine(next)
	}
}
