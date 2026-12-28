import { padHex } from 'viem'
import { startTransaction } from './startTransaction.js'

const MAX_READS = 4

/** @param {string | undefined} word */
const toWord = (word) =>
	padHex(/** @type {import('viem').Hex} */ (`0x${(word ?? '0').replace(/^0x/, '')}`), { size: 32 })

/**
 * Reads what the failing contract looked at just before it stopped: the last storage slots it loaded, the opcode
 * and program counter that ended it, and whether any contract read the block timestamp or a block hash.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Open engine.
 * @param {import('./types.js').ReplayTransaction} transaction - Failing transaction.
 * @param {number} depth - Call depth of the failing frame. The top frame is 1.
 * @returns {Promise<{readsTimestamp: boolean, readsBlockHash: boolean, stoppedAt?: {pc: number, op: string}, storageReads: Array<{slot: import('viem').Hex, value: import('viem').Hex}>}>} Evidence.
 *
 * @example
 * ```js
 * import { readFailureEvidence } from './readFailureEvidence.js'
 *
 * const { storageReads } = await readFailureEvidence(engine, transaction, 1)
 * ```
 */
export const readFailureEvidence = async (engine, transaction, depth) => {
	/** @type {{structLogs: Array<{pc: number, op: string, depth: number, stack?: string[]}>, truncated?: boolean}} */
	let trace
	try {
		trace = await engine.request('debug_traceCall', [
			(await startTransaction(engine, transaction)).call,
			'latest',
			{ disableStorage: true },
		])
	} catch {
		// Long executions exceed the engine's trace budget. The call tree still explains them.
		return { readsTimestamp: true, readsBlockHash: true, storageReads: [] }
	}
	const steps = trace.structLogs
	const readsTimestamp = steps.some((step) => step.op === 'TIMESTAMP')
	const readsBlockHash = steps.some((step) => step.op === 'BLOCKHASH')
	const end = trace.truncated ? -1 : steps.findLastIndex((step) => step.depth === depth)
	const last = steps[end]
	if (!last) return { readsTimestamp, readsBlockHash, storageReads: [] }
	/** @type {Array<{slot: import('viem').Hex, value: import('viem').Hex}>} */
	const storageReads = []
	for (let index = end; index >= 0 && storageReads.length < MAX_READS; index--) {
		const step = steps[index]
		if (!step || step.depth < depth) break
		if (step.depth !== depth || step.op !== 'SLOAD') continue
		storageReads.unshift({ slot: toWord(step.stack?.at(-1)), value: toWord(steps[index + 1]?.stack?.at(-1)) })
	}
	return { readsTimestamp, readsBlockHash, stoppedAt: { pc: last.pc, op: last.op }, storageReads }
}
