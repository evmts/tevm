import { toHex } from 'viem'
import { chainGas } from './chainGas.js'
import { openReplayEngine } from './openReplayEngine.js'
import { traceTransaction } from './traceTransaction.js'

const GAS_CAP = 16_777_216n
const DAY = 86_400n
/** The cause is already known. A slow endpoint must not hold it back. */
const TIME_LIMIT_MS = 8_000

/** @typedef {{change: string, result: 'succeeds' | 'still reverts' | 'reverts differently', gasUsed: string}} Probe */

/**
 * Tests simple explanations by changing one input at a time and running the transaction again: more gas, a funded
 * account, more tokens, a token approval that runs first, or a different block time. A probe that succeeds shows that the changed input caused the failure.
 *
 * @param {import('./types.js').ReplayInput & {postingGas?: bigint}} input - Failing call with a recording reader, and the gas the chain charges for posting it.
 * @param {WebAssembly.Module} wasm - Engine module.
 * @param {{returnData: string, readsTimestamp: boolean, payer?: import('viem').Address, repairs?: import('./tokenRepair.js').Repair[]}} failure - Observed failure. `payer` lacked ETH.
 * @returns {Promise<Probe[]>} One entry per tested change. Tests that could not read their state in time are left out.
 *
 * @example
 * ```js
 * import { probeCauses } from './probeCauses.js'
 *
 * const probes = await probeCauses(input, wasm, { returnData: '0x', readsTimestamp: false })
 * ```
 */
export const probeCauses = async (input, wasm, failure) => {
	const { postingGas = 0n } = input
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer
	/** @type {Promise<never>} */
	const late = new Promise((_resolve, reject) => {
		timer = setTimeout(() => reject(new Error('The tested changes took too long.')), TIME_LIMIT_MS)
	})
	late.catch(() => undefined)
	/** @param {string} change @param {Partial<import('./types.js').ReplayInput>} override @param {(engine: Awaited<ReturnType<typeof openReplayEngine>>) => Promise<unknown>} [prepare] @returns {Promise<Probe | undefined>} */
	const test = async (change, override, prepare) => {
		let isIncomplete = false
		/** @template T @param {Promise<T>} read @returns {Promise<T>} */
		const inTime = (read) =>
			Promise.race([read, late]).catch((error) => {
				isIncomplete = true
				throw error
			})
		const reader = {
			...input.reader,
			account: (/** @type {import('viem').Address} */ address) => inTime(input.reader.account(address)),
			storage: (/** @type {import('viem').Address} */ address, /** @type {import('viem').Hex} */ slot) =>
				inTime(input.reader.storage(address, slot)),
		}
		const next = { ...input, reader, ...override }
		/** @type {Awaited<ReturnType<typeof openReplayEngine>> | undefined} */
		let engine
		try {
			engine = await openReplayEngine(next, wasm)
			await prepare?.(engine)
			const { outcome } = await traceTransaction(engine, next.transaction)
			const added = await chainGas(engine, next, next.transaction, outcome)
			// The engine reports a failed read as a revert.
			if (isIncomplete) return undefined
			const same = outcome.returnData === failure.returnData
			const result = outcome.status === 'success' ? 'succeeds' : same ? 'still reverts' : 'reverts differently'
			return { change, result, gasUsed: (BigInt(outcome.gasUsed) + added).toString() }
		} catch {
			// A probe can leave the recorded state. It then proves nothing, so it is left out.
			return undefined
		} finally {
			engine?.close()
		}
	}
	const { transaction, block } = input
	const { payer, repairs = [], readsTimestamp } = failure
	const limit = BigInt(block.gasLimit) < GAS_CAP ? BigInt(block.gasLimit) : GAS_CAP
	const time = BigInt(block.timestamp)
	/** Tests the repairs in order until one works. */
	const testRepairs = async () => {
		/** @type {Array<Probe | undefined>} */
		const tested = []
		for (const { change, apply } of repairs) {
			const probe = await test(change, {}, apply)
			tested.push(probe)
			if (probe?.result === 'succeeds') break
		}
		return tested
	}
	// Each test has its own engine. A changed run can read new state, so running them together saves round trips.
	const probes = await Promise.all([
		BigInt(transaction.gas) < limit
			? test(`gas limit ${limit + postingGas} instead of ${BigInt(transaction.gas) + postingGas}`, {
					transaction: { ...transaction, gas: toHex(limit) },
				})
			: undefined,
		payer
			? test(`${payer} funded with 1,000,000 ETH`, {}, (engine) =>
					engine.request('anvil_setBalance', [payer, toHex(10n ** 24n)]),
				)
			: undefined,
		testRepairs(),
		readsTimestamp && time > DAY + 1n
			? test('block time 1 day earlier', { block: { ...block, timestamp: toHex(time - DAY) } })
			: undefined,
		readsTimestamp ? test('block time 1 day later', { block: { ...block, timestamp: toHex(time + DAY) } }) : undefined,
	])
	clearTimeout(timer)
	return probes.flat().filter((probe) => probe !== undefined)
}
