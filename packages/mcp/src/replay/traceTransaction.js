import { startTransaction } from './startTransaction.js'

/**
 * Lists the logs of a call tree in emission order. Logs of a reverted frame and its children are dropped.
 * @param {import('./types.js').CallFrame} frame
 * @returns {import('./types.js').CallLog[]}
 */
const survivingLogs = (frame) => {
	if (frame.error) return []
	const own = (frame.logs ?? []).map((log) => ({
		position: Number(/** @type {{position?: string}} */ (log).position ?? 0),
		log: { address: log.address, topics: log.topics, data: log.data },
	}))
	/** @type {import('./types.js').CallLog[]} */
	const ordered = []
	const calls = frame.calls ?? []
	for (let index = 0; index <= calls.length; index++) {
		for (const { position, log } of own) if (position === index) ordered.push(log)
		const child = calls[index]
		if (child) ordered.push(...survivingLogs(child))
	}
	return ordered
}

/**
 * Traces one transaction against the engine's current state without committing it.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Open engine.
 * @param {import('./types.js').ReplayTransaction} transaction - Transaction to trace.
 * @returns {Promise<{frame: import('./types.js').CallFrame, outcome: import('./types.js').ReplayOutcome}>} Call tree and outcome.
 *
 * @example
 * ```js
 * import { traceTransaction } from './traceTransaction.js'
 *
 * const { outcome } = await traceTransaction(engine, transaction)
 * ```
 */
export const traceTransaction = async (engine, transaction) => {
	const { call, totalGas } = await startTransaction(engine, transaction)
	/** @type {import('./types.js').CallFrame} */
	const frame = await engine.request('debug_traceCall', [
		call,
		'latest',
		{ tracer: 'callTracer', tracerConfig: { withLog: true } },
	])
	return {
		frame,
		outcome: {
			status: frame.error ? 'reverted' : 'success',
			gasUsed: totalGas(frame.gasUsed),
			returnData: frame.output ?? '0x',
			logs: survivingLogs(frame),
		},
	}
}
