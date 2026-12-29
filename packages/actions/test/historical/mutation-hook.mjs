import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

// In-memory negative controls only; production files are never edited.
const mutations = {
	keyCase: ['erc20BalanceSlotCandidates.js', 'pad(raw).toLowerCase()', 'pad(raw)'],
	retryMethod: [
		'simulateWithSimulateV1.js',
		"method: 'eth_simulateV1',",
		"method: executionId ? 'eth_simulateV1' : 'eth_call',",
	],
	retryTail: ['simulateWithSimulateV1.js', 'blockTag,\n', 'blockTag, ...(executionId ? [] : [null]),\n'],
	eagerKeys: [
		'erc20BalanceSlotCandidates.js',
		'for (const key of accessListKeys)',
		'for (const key of [...accessListKeys])',
	],
	pad: ['tevmSetAccount.js', ".padStart(64, '0')", ".padEnd(64, '0')"],
	cleanup: ['withSnapshot.js', 'reverted !== true', 'reverted === true'],
	rawData: ['tevmCall.js', 'return { rawData }', "return { rawData: '0x' }"],
	nativeLog: [
		'extractAssetChanges.js',
		'traceTransfers && emitter === nativeLogAddress',
		'emitter === nativeLogAddress',
	],
	rollback: [
		'withStorageRollback.js',
		'await write(previous)',
		'await write(previous); throw new Error("mutated rollback")',
	],
	probe: ['findErc20BalanceSlot.js', 'if ((await read(word)) !== BigInt(word)) return false', 'await read(word)'],
	gas: ['tevmSimulate.js', 'total + call.gasUsed', 'total + 0n'],
	awaitTrace: ['traceSimulateCall.js', 'await Promise.all([', 'Promise.all(['],
}
const name = process.env.TEVM_ACTIONS_MUTANT
if (!Object.hasOwn(mutations, name)) throw Error('Select a known TEVM_ACTIONS_MUTANT')
const selected = mutations[name]
registerHooks({
	load(url, context, next) {
		if (!url.endsWith(`/packages/actions/src/${selected[0]}`)) return next(url, context)
		const source = readFileSync(new URL(url), 'utf8')
		if (!source.includes(selected[1])) throw Error(`Mutation anchor absent: ${selected[0]}`)
		return { format: 'module', source: source.replace(selected[1], selected[2]), shortCircuit: true }
	},
})
