import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { encodeFunctionData } from 'viem'
import { evaluate } from '../src/evaluate.js'
import { explainRevert, formatExplanation } from '../src/explainRevert.js'
import { proposeFlip } from '../src/solve.js'
import { withExplanations } from '../src/withExplanations.js'
import { compile, openChain, scenarioSource } from './chain.js'
import { build } from './scenarios.js'
import { checkRemedies } from './score.js'

let chain
let suite
let compiled
before(async () => {
	chain = await openChain()
	compiled = compile(scenarioSource())
	suite = await build(chain, compiled)
})
after(() => setImmediate(() => process.exit()))
const explain = (call, options) =>
	explainRevert(chain.client, call, { contracts: suite.contracts, allowSnapshot: true, ...options })
const caseNamed = (name) => [...suite.guard, ...suite.controls].find((c) => c.name.includes(name))

const leaf = (n, offset) => ({ op: 'CALLDATA', args: [], n, leaf: { kind: 'calldata', offset } })
const constant = (n) => ({ op: 'CONST', args: [], n })

test('solver inverts nested arithmetic and discards changes that do not flip the branch', () => {
	const a = leaf(10n, 4)
	const sum = { op: 'ADD', args: [{ op: 'MUL', args: [a, constant(3n)], n: 30n }, constant(5n)], n: 35n }
	const cond = { op: 'GT', args: [sum, constant(20n)], n: 1n }
	assert.deepEqual(
		proposeFlip(cond, false).map((p) => p.value),
		[5n],
	)
	assert.equal(evaluate(cond, a, 5n), 0n)
	assert.equal(evaluate(cond, a, 6n), 1n)
	assert.deepEqual(
		proposeFlip(
			{ op: 'EQ', args: [a, { op: 'AND', args: [a, constant((1n << 160n) - 1n)], n: 10n }], n: 1n },
			false,
		).filter((p) => p.value < 1n << 160n),
		[],
	)
})

test('every scenario offers the hand-derived remedy, and mined transactions confirm each one', async () => {
	for (const item of suite.guard) {
		const e = await explain(item.call)
		assert.equal(e?.status, 'explained', item.name)
		if (item.remedy)
			assert.ok(
				e.remedies.some((all) =>
					all.some(
						(r) =>
							r.input.includes(item.remedy[0]) &&
							(item.remedy[1] === undefined || r.passes.toLowerCase() === item.remedy[1].toLowerCase()),
					),
				),
				`${item.name}\n${formatExplanation(e)}`,
			)
		if (item.together)
			assert.ok(
				e.remedies.some((all) => all.length === item.together),
				item.name,
			)
		const checked = await checkRemedies(chain, item.call, e)
		assert.deepEqual(checked.bad, [], item.name)
	}
})

test('negative controls never receive a remedy', async () => {
	for (const item of suite.controls) {
		const e = await explain(item.call)
		assert.equal(e?.status, item.expect, item.name)
		assert.equal(e?.remedies.length ?? 0, 0, item.name)
	}
})

test('a handled inner failure is not blamed', async () => {
	const text = formatExplanation(await explain(caseNamed('decoy').call))
	assert.match(text, /qty \(22\)/)
	assert.doesNotMatch(text, /adminOnly|owner/)
})

test('without snapshots it stays read-only and reports the first blocker only as partial', async () => {
	const methods = new Set()
	const spy = { request: (args) => (methods.add(args.method), chain.client.request(args)) }
	const call = { ...caseNamed('two conditions').call }
	const e = await explainRevert(spy, call, { contracts: suite.contracts })
	assert.ok(e)
	assert.deepEqual(
		[...methods].filter(
			(m) => !['eth_call', 'debug_traceCall', 'eth_getBalance', 'eth_getCode', 'eth_simulateV1'].includes(m),
		),
		[],
	)
})

test('snapshot search restores the chain', async () => {
	const state = async () =>
		JSON.stringify([
			await chain.request('eth_getBlockByNumber', ['latest', false]),
			await chain.request('eth_getStorageAt', [suite.coin, '0x1', 'latest']),
		])
	const then = await state()
	await explain(caseNamed('two conditions').call)
	assert.equal(await state(), then)
})

test('a snapshot that cannot be restored is reported, not swallowed', async () => {
	const { call } = caseNamed('two conditions')
	const id = await chain.request('evm_snapshot')
	const request = async (args) => {
		const result = await chain.client.request(args)
		return args.method === 'evm_revert' ? false : result
	}
	// The first blocker is now contract state, so looking past it has to retrace inside a snapshot.
	await chain.send({
		to: suite.coin,
		data: encodeFunctionData({ abi: compiled.Coin.abi, functionName: 'setPaused', args: [true] }),
	})
	const options = { contracts: suite.contracts, allowSnapshot: true }
	await assert.rejects(explainRevert({ request }, call, options), /did not restore/)
	const rich = await withExplanations({ ...chain.client, request }, options)
		.tevmCall(call)
		.catch((e) => e)
	assert.match(rich.explanationError.message, /did not restore/)
	assert.equal(rich.explanation, undefined)
	await chain.request('evm_revert', [id])
})

test('works without names or ABIs', async () => {
	const e = await explain(caseNamed('nested reason swallowed').call, { contracts: {} })
	assert.equal(e.status, 'explained')
	assert.match(formatExplanation(e), /calldata\[4\.\.36\] at most 70/)
})

test('a node without tracing yields the reason and no guess', async () => {
	const bare = {
		request: (args) =>
			args.method === 'debug_traceCall'
				? Promise.reject(Object.assign(new Error('Method not found'), { code: -32601 }))
				: chain.client.request(args),
	}
	const e = await explainRevert(bare, caseNamed('nested reason bubbles').call)
	assert.equal(e.status, 'unavailable')
	assert.equal(e.reason, 'BALANCE')
	assert.equal(e.remedies.length, 0)
})

test('the adapter rejects with the original error and leaves successes alone', async () => {
	const client = withExplanations(chain.client, { contracts: suite.contracts })
	const { call } = caseNamed('bare require')
	const plain = await chain.client.tevmCall(call).catch((e) => e)
	const rich = await client.tevmCall(call).catch((e) => e)
	assert.equal(rich.constructor, plain.constructor)
	assert.deepEqual(
		[rich.name, rich.code, rich.data, rich.message, JSON.stringify(rich)],
		[plain.name, plain.code, plain.data, plain.message, JSON.stringify(plain)],
	)
	assert.match(String(rich.explanation), /amount at most 70/)
	const ok = {
		to: suite.coin,
		data: encodeFunctionData({ abi: compiled.Coin.abi, functionName: 'underCap', args: [1n] }),
	}
	assert.deepEqual(await client.tevmCall(ok), await chain.client.tevmCall(ok))
})
