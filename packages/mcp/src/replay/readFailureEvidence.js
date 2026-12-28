import { padHex } from 'viem'
import { startTransaction } from './startTransaction.js'

const MAX_READS = 4

/** @param {string | undefined} word - Stack word without padding. */
export const toWord = (word) =>
	padHex(/** @type {import('viem').Hex} */ (`0x${(word ?? '0').replace(/^0x/, '')}`), { size: 32 })

/** Instructions that end a call without an error. */
const ENDINGS = new Set(['STOP', 'RETURN', 'SELFDESTRUCT'])

/**
 * Finds the last step of the failing call. A caller can make another successful call at the same depth before it passes
 * an error on, so the last step at that depth is not always the right one.
 * @param {ReadonlyArray<{op: string, depth: number}>} steps
 * @param {number} depth
 */
const lastFailingStep = (steps, depth) =>
	steps.findLastIndex(
		(step, index) => step.depth === depth && (steps[index + 1]?.depth ?? 0) < depth && !ENDINGS.has(step.op),
	)

/**
 * Reads what the failing contract looked at just before it stopped: the last storage slots it loaded, the opcode
 * and program counter that ended it, and the block values that any contract read.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Open engine.
 * @param {import('./types.js').ReplayTransaction} transaction - Failing transaction.
 * @param {number} depth - Call depth of the failing frame. The top frame is 1.
 * @returns {Promise<{readsTimestamp: boolean, readsBlobFee: boolean, blockHashes: bigint[], stoppedAt?: {pc: number, op: string}, storageReads: Array<{slot: import('viem').Hex, value: import('viem').Hex}>, reads: Map<string, bigint>}>} Evidence.
 *   `blockHashes` holds the block numbers passed to `BLOCKHASH`, and `reads` the last value of every slot that the
 *   failing call loaded.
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
		return { readsTimestamp: true, readsBlobFee: false, blockHashes: [], storageReads: [], reads: new Map() }
	}
	const steps = trace.structLogs
	const blocks = {
		readsTimestamp: trace.truncated === true || steps.some((step) => step.op === 'TIMESTAMP'),
		readsBlobFee: steps.some((step) => step.op === 'BLOBBASEFEE'),
		blockHashes: steps.filter((step) => step.op === 'BLOCKHASH').map((step) => BigInt(toWord(step.stack?.at(-1)))),
	}
	const end = trace.truncated ? -1 : lastFailingStep(steps, depth)
	const last = steps[end]
	if (!last) return { ...blocks, storageReads: [], reads: new Map() }
	/** @type {Array<{slot: import('viem').Hex, value: import('viem').Hex}>} */
	const storageReads = []
	/** @type {Map<string, bigint>} */
	const reads = new Map()
	for (let index = end; index >= 0; index--) {
		const step = steps[index]
		if (!step || step.depth < depth) break
		// A load that ran out of gas has no value.
		if (step.depth !== depth || step.op !== 'SLOAD' || steps[index + 1]?.depth !== depth) continue
		const [slot, value] = [toWord(step.stack?.at(-1)), toWord(steps[index + 1]?.stack?.at(-1))]
		if (storageReads.length < MAX_READS) storageReads.unshift({ slot, value })
		if (!reads.has(slot)) reads.set(slot, BigInt(value))
	}
	return { ...blocks, stoppedAt: { pc: last.pc, op: last.op }, storageReads, reads }
}
