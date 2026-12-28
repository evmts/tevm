import { toHex } from 'viem'
import { applyTransaction } from './applyTransaction.js'
import { openReplayEngine } from './openReplayEngine.js'
import { traceTransaction } from './traceTransaction.js'

const GAS_CAP = 16_777_216n
const DAY = 86_400n

/** @typedef {{change: string, result: 'succeeds' | 'still reverts' | 'reverts differently', gasUsed: string}} Probe */

/**
 * Tests simple explanations by changing one input at a time and running the transaction again: more gas, a funded
 * sender, a token approval that runs first, or a different block time. A probe that succeeds shows that the changed input caused the failure.
 *
 * @param {import('./types.js').ReplayInput} input - Failing call with a recording reader.
 * @param {WebAssembly.Module} wasm - Engine module.
 * @param {{returnData: string, readsTimestamp: boolean, outOfFunds: boolean, repair?: ReturnType<typeof import('./tokenRepair.js').tokenRepair>}} failure - Observed failure.
 * @returns {Promise<Probe[]>} One entry per tested change.
 *
 * @example
 * ```js
 * import { probeCauses } from './probeCauses.js'
 *
 * const probes = await probeCauses(input, wasm, { returnData: '0x', readsTimestamp: false, outOfFunds: false })
 * ```
 */
export const probeCauses = async (input, wasm, failure) => {
	/** @type {Probe[]} */
	const probes = []
	/** @param {string} change @param {Partial<import('./types.js').ReplayInput>} override @param {(engine: Awaited<ReturnType<typeof openReplayEngine>>) => Promise<unknown>} [prepare] */
	const test = async (change, override, prepare) => {
		const next = { ...input, ...override }
		/** @type {Awaited<ReturnType<typeof openReplayEngine>> | undefined} */
		let engine
		try {
			engine = await openReplayEngine(next, wasm)
			await prepare?.(engine)
			const { outcome } = await traceTransaction(engine, next.transaction)
			const same = outcome.returnData === failure.returnData
			const result = outcome.status === 'success' ? 'succeeds' : same ? 'still reverts' : 'reverts differently'
			probes.push({ change, result, gasUsed: BigInt(outcome.gasUsed).toString() })
		} catch {
			// A probe can leave the recorded state. It then proves nothing, so it is left out.
		} finally {
			engine?.close()
		}
	}
	const { transaction, block } = input
	const limit = BigInt(block.gasLimit) < GAS_CAP ? BigInt(block.gasLimit) : GAS_CAP
	if (BigInt(transaction.gas) < limit)
		await test(`gas limit ${limit} instead of ${BigInt(transaction.gas)}`, {
			transaction: { ...transaction, gas: toHex(limit) },
		})
	if (failure.outOfFunds)
		await test('sender funded with 1,000,000 ETH', {}, (engine) =>
			engine.request('anvil_setBalance', [transaction.from, toHex(10n ** 24n)]),
		)
	const { repair } = failure
	if (repair) await test(repair.change, {}, (engine) => applyTransaction(engine, repair.transaction))
	if (failure.readsTimestamp) {
		const time = BigInt(block.timestamp)
		if (time > DAY + 1n) await test('block time 1 day earlier', { block: { ...block, timestamp: toHex(time - DAY) } })
		await test('block time 1 day later', { block: { ...block, timestamp: toHex(time + DAY) } })
	}
	return probes
}
