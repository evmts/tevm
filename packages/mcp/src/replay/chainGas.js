import { startTransaction } from './startTransaction.js'

/** Blocks from which Polygon charges more for cold storage (PIP-88, "Chicago"), from the Bor chain config. */
const PIP88_BLOCKS = /** @type {Record<number, bigint>} */ ({ 137: 87_218_600n, 80002: 38_358_000n })

/** Ethereum's price of an operation, and what PIP-88 adds to it. A cold write that changes a used slot costs the same. */
const COLD_SLOAD = { price: 2_100, added: 3_360n }
const SSTORE = new Map([
	[2_200, 840n],
	[22_100, 840n],
	[2_900, -840n],
])

/**
 * Computes the gas that a chain charges on top of Ethereum's rules, which are the only ones the engine knows. Arbitrum
 * charges for posting the transaction to its parent chain, and Polygon charges more for cold storage.
 *
 * Polygon's higher precompile prices are not included. A run that uses them does not match its receipt exactly.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Engine holding the state before the transaction.
 * @param {{chainId: number, block: import('./types.js').BlockEnvironment, postingGas?: bigint}} chain - Chain, block and posting charge.
 * @param {import('./types.js').ReplayTransaction} transaction - Transaction to price.
 * @param {import('./types.js').ReplayOutcome} outcome - Result of the engine.
 * @returns {Promise<bigint>} Gas to add to the engine's result.
 *
 * @example
 * ```js
 * import { chainGas } from './chainGas.js'
 *
 * const total = BigInt(outcome.gasUsed) + (await chainGas(engine, replayCase, transaction, outcome))
 * ```
 */
export const chainGas = async (engine, { chainId, block, postingGas = 0n }, transaction, outcome) => {
	const start = PIP88_BLOCKS[chainId]
	if (start === undefined || BigInt(block.number) < start) return postingGas
	/** @type {{structLogs: Array<{op: string, gasCost: number}>}} */
	const { structLogs } = await engine
		.request('debug_traceCall', [
			(await startTransaction(engine, transaction)).call,
			'latest',
			{ disableStorage: true, disableStack: true },
		])
		// Long executions exceed the engine's trace budget. The comparison with the receipt then shows the difference.
		.catch(() => ({ structLogs: [] }))
	let added = 0n
	for (const { op, gasCost } of structLogs) {
		if (op === 'SLOAD' && gasCost === COLD_SLOAD.price) added += COLD_SLOAD.added
		if (op === 'SSTORE') added += SSTORE.get(gasCost) ?? 0n
	}
	// A call that ran out of gas already used all of it.
	const left = BigInt(transaction.gas) - BigInt(outcome.gasUsed)
	return postingGas + (added < left ? added : left)
}
