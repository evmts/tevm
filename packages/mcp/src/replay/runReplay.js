import { bundleReader } from './bundleReader.js'
import { openReplayEngine } from './openReplayEngine.js'
import { traceTransaction } from './traceTransaction.js'

/** @typedef {{gas?: import('viem').Hex, value?: import('viem').Hex, timestamp?: import('viem').Hex, senderBalance?: import('viem').Hex}} ReplayChanges */

/**
 * Stands in for a run that stopped because it needed state outside the bundle.
 * @param {import('./types.js').ReplayTransaction} transaction
 * @returns {Awaited<ReturnType<typeof traceTransaction>>}
 */
const unfinished = ({ from, to, gas, data }) => ({
	frame: {
		type: to ? 'CALL' : 'CREATE',
		from,
		...(to ? { to } : {}),
		gas,
		gasUsed: '0x0',
		input: data,
		error: 'missing state',
	},
	outcome: { status: 'reverted', gasUsed: '0x0', returnData: '0x', logs: [] },
})

/**
 * Runs a replay bundle with no network access and compares the result with the recorded one. This function runs in
 * Node.js and in browsers.
 *
 * @param {import('./types.js').ReplayBundle} bundle - Parsed bundle.
 * @param {WebAssembly.Module | Uint8Array<ArrayBuffer>} wasm - Engine module.
 * @param {ReplayChanges} [changes] - Inputs to change for a what-if run.
 * @returns {Promise<{reproduced: boolean, differences: string[], missing: string[], outcome: import('./types.js').ReplayOutcome, frame: import('./types.js').CallFrame}>} Result.
 *   A non-empty `missing` means the run left the recorded state, so its outcome proves nothing.
 *
 * @example
 * ```js
 * import { loadEngineWasm } from './loadEngineWasm.js'
 * import { runReplay } from './runReplay.js'
 *
 * const { reproduced } = await runReplay(bundle, await loadEngineWasm())
 * ```
 */
export const runReplay = async (bundle, wasm, changes = {}) => {
	const reader = bundleReader(bundle.state)
	const block = { ...bundle.block, ...(changes.timestamp ? { timestamp: changes.timestamp } : {}) }
	const transaction = {
		...bundle.transaction,
		...(changes.gas ? { gas: changes.gas } : {}),
		...(changes.value ? { value: changes.value } : {}),
	}
	const engine = await openReplayEngine(
		{ chainId: bundle.chainId, hardfork: bundle.hardfork, block, transaction, reader },
		wasm,
	)
	try {
		reader.strict()
		if (changes.senderBalance) await engine.request('anvil_setBalance', [transaction.from, changes.senderBalance])
		const { frame, outcome } = await traceTransaction(engine, transaction).catch((error) => {
			if (reader.missing.length === 0) throw error
			return unfinished(transaction)
		})
		const { expected } = bundle
		/** @type {string[]} */
		const differences = []
		for (const key of /** @type {const} */ (['status', 'gasUsed', 'returnData']))
			if (outcome[key].toLowerCase() !== expected[key].toLowerCase())
				differences.push(`${key}: expected ${expected[key].slice(0, 74)}, got ${outcome[key].slice(0, 74)}`)
		if (JSON.stringify(outcome.logs).toLowerCase() !== JSON.stringify(expected.logs).toLowerCase())
			differences.push(`logs: expected ${expected.logs.length}, got ${outcome.logs.length} or different contents`)
		for (const what of reader.missing) differences.push(`missing state: ${what}`)
		return { reproduced: differences.length === 0, differences, missing: reader.missing, outcome, frame }
	} finally {
		engine.close()
	}
}
