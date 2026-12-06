// Differential fuzz: the compiled Lean oracle (`transition-spec`) against TEVM's live JavaScript.
// Each case is one randomized state transition (a poll sequence, a backend response, or a
// storage write with injected backend faults) run through both and compared exactly.
// Run:   node --test specs/lean/transition/diff-fuzz.test.mjs
//        TRANSITION_SPEC_SEED=<n> varies the seed; TRANSITION_SPEC_CASES=<n> sets cases per domain.
// Setup: see ../oracle.mjs for LEAN_SKIP_BUILD and ELAN_HOME.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { before, describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { buildOracle, REPO_ROOT } from '../oracle.mjs'

const here = import.meta.dirname
const load = (relative) => import(pathToFileURL(join(REPO_ROOT, relative)).href)

const { createBlockPoller } = await load('packages/node/src/createBlockPoller.js')
const { parseRpcResponse } = await load('packages/node/src/parseRpcResponse.js')
const { NativeRpcError } = await load('packages/node/src/NativeRpcError.js')
const { withStorageRollback } = await load('packages/actions/src/withStorageRollback.js')

const seed = Number(process.env.TRANSITION_SPEC_SEED ?? 20261205)
const perDomain = Number(process.env.TRANSITION_SPEC_CASES ?? 4000)
let prngState = seed >>> 0
/** mulberry32 */
const random = () => {
	prngState = (prngState + 0x6d2b79f5) >>> 0
	let t = prngState
	t = Math.imul(t ^ (t >>> 15), t | 1)
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const int = (max) => Math.floor(random() * max)
const pick = (items) => items[int(items.length)]
const chance = (p) => random() < p

/** @type {Array<{domain: string, query: string, actual: string, input: unknown}>} */
const cases = []

// 1. Block poller: createBlockPoller.emitBlocks

/**
 * Drive the real poller with a scripted head and one unfetchable block per poll.
 * @param {Array<{t: 's'} | {t: 'p', head: number, missing?: number}>} ops
 */
const runPoller = async (ops) => {
	let head = 0
	let missing = -1
	/** @type {number[]} */
	const emitted = []
	const events = {
		listenerCount: (event) => (event === 'block' ? 1 : 0),
		emit: (_event, block) => emitted.push(Number(BigInt(block.number))),
	}
	const execute = async ({ method, params }) => {
		if (method === 'eth_blockNumber') return `0x${head.toString(16)}`
		return Number(BigInt(params[0])) === missing ? null : { number: params[0] }
	}
	const blocks = createBlockPoller({
		// The harness calls poll() itself, so the queued baseline poll and the timer never run.
		enqueue: () => Promise.resolve(),
		execute,
		events,
		isClosed: () => false,
		observe: (work) => work(),
	})
	const answers = []
	for (const op of ops) {
		if (op.t === 's') {
			// A first listener after the timer stopped starts a new subscription.
			blocks.stop()
			blocks.onChange('block')
			blocks.stop()
			continue
		}
		head = op.head
		missing = op.missing ?? -1
		emitted.length = 0
		await blocks.poll()
		answers.push(`e${emitted.join('.')}`)
	}
	return answers.join(',')
}

const genPollerOps = () => {
	const ops = []
	let head = 0
	const length = 1 + int(12)
	for (let i = 0; i < length; i++) {
		if (chance(0.2)) {
			ops.push({ t: 's' })
			continue
		}
		const previous = head
		const move = random()
		if (move < 0.5) head += int(6)
		else if (move < 0.7) head += 60 + int(12)
		else if (move < 0.8) head += 64 + int(400)
		else if (move < 0.9) head = Math.max(0, head - 1 - int(8))
		const op = { t: 'p', head }
		if (chance(0.3) && head > 0)
			op.missing = head > previous && chance(0.7) ? previous + 1 + int(head - previous) : int(head + 2)
		ops.push(op)
	}
	// Every sequence ends in a poll, so it always has an observable answer.
	if (ops.at(-1).t === 's') ops.push({ t: 'p', head: head + int(4) })
	return ops
}

for (let i = 0; i < perDomain; i++) {
	const ops = genPollerOps()
	const query = `P,${ops.map((op) => (op.t === 's' ? 's' : `p${op.head}${op.missing === undefined ? '' : `m${op.missing}`}`)).join(',')}`
	cases.push({ domain: 'poller', query, input: ops, actual: await runPoller(ops) })
}

// 2. Backend response classification: parseRpcResponse

const JSON_VALUES = [null, 0, 1, '0x1', '', true, false, [], {}, { nested: [1, { a: null }] }]
const NON_OBJECTS = ['null', '[]', '[{"jsonrpc":"2.0","id":1,"result":1}]', '"text"', '42', 'true', '0']
const BAD_ERRORS = [
	null,
	'boom',
	[],
	42,
	{},
	{ code: 1 },
	{ message: 'm' },
	{ code: '1', message: 'm' },
	{ code: 1.5, message: 'm' },
	{ code: 1, message: 7 },
	{ code: null, message: 'm' },
]

const genResponse = () => {
	const expected = int(2 ** 31)
	const fields = {
		isObject: !chance(0.08),
		version2: !chance(0.12),
		hasResult: chance(0.5),
		hasError: chance(0.5),
		errorOk: chance(0.6),
	}
	const idKind = pick(['match', 'match', 'match', 'num', 'null', 'null', 'other'])
	if (!fields.isObject) return { expected, fields, id: 'x', json: pick(NON_OBJECTS) }
	const response = {}
	if (fields.version2) response.jsonrpc = '2.0'
	else if (chance(0.7)) response.jsonrpc = pick(['1.0', 2, '2', null, '2.00'])
	let id = 'x'
	if (idKind === 'match') {
		response.id = expected
		id = `n${expected}`
	} else if (idKind === 'num') {
		// An integer that is not the expected id (the model's ids are naturals).
		const other = expected + 1 + int(1000)
		response.id = other
		id = `n${other}`
	} else if (idKind === 'null') {
		response.id = null
		id = 'z'
	} else if (chance(0.8)) {
		response.id = pick([String(expected), expected + 0.5, true, {}, [expected], -1 - expected])
	}
	if (fields.hasResult) response.result = pick(JSON_VALUES)
	if (fields.hasError)
		response.error = fields.errorOk
			? {
					code: pick([-32000, -32601, -32602, 3, 0, 1e21]),
					message: pick(['', 'boom', 'execution reverted']),
					...(chance(0.3) ? { data: pick(JSON_VALUES) } : {}),
				}
			: pick(BAD_ERRORS)
	return { expected, fields, id, json: JSON.stringify(response) }
}

const bit = (value) => (value ? '1' : '0')
for (let i = 0; i < perDomain; i++) {
	const { expected, fields, id, json } = genResponse()
	let actual
	try {
		parseRpcResponse(json, expected)
		actual = 'result'
	} catch (error) {
		actual = error instanceof NativeRpcError ? 'rpcError' : 'fault'
	}
	const query = `R,${bit(fields.isObject)},${bit(fields.version2)},${id},${bit(fields.hasResult)},${bit(fields.hasError)},${bit(fields.errorOk)},${expected}`
	cases.push({ domain: 'response', query, input: { json, expected }, actual })
}

// 3. Storage write with rollback: withStorageRollback

const WORDS = [0n, 1n, 0x2an, 2n ** 255n, 2n ** 256n - 1n]
const genWord = () =>
	chance(0.5) ? pick(WORDS) : BigInt(`0x${Array.from({ length: 1 + int(64) }, () => int(16).toString(16)).join('')}`)
const INVALID_WORDS = ['0x1', null, 5, `0x${'g'.repeat(64)}`, `0x${'0'.repeat(66)}`, '', `${'0'.repeat(64)}`]

/**
 * Run the real `withStorageRollback` on a fake node that applies the scenario's faults.
 * @param {{initial: bigint, initialValid: boolean, invalidWord: unknown, writes: {word: bigint, fault: string}[], runFails: boolean, restore: string, rejectByThrow: boolean, upper: boolean}} scenario
 */
const runRollback = async (scenario) => {
	let storage = scenario.initial
	let reads = 0
	let writeIndex = 0
	let restoring = false
	const wordHex = (value) => {
		const digits = value.toString(16).padStart(64, '0')
		return `0x${scenario.upper ? digits.toUpperCase() : digits}`
	}
	const client = {
		request: async ({ method, params }) => {
			if (method === 'eth_getStorageAt') {
				reads++
				return reads === 1 && !scenario.initialValid ? scenario.invalidWord : wordHex(storage)
			}
			assert.equal(method, 'anvil_setStorageAt')
			const fault = restoring ? scenario.restore : scenario.writes[writeIndex++].fault
			if (fault === 'o') {
				storage = BigInt(params[2])
				return true
			}
			if (fault === 'd') return true
			if (scenario.rejectByThrow) throw new Error('backend rejected the write')
			return false
		},
	}
	const boom = new Error('callback failed')
	const done = Symbol('done')
	let exit
	try {
		const value = await withStorageRollback(client, `0x${'11'.repeat(20)}`, `0x${'00'.repeat(32)}`, async (write) => {
			try {
				for (const { word } of scenario.writes) await write(wordHex(word))
				if (scenario.runFails) throw boom
			} catch (error) {
				// Every write after the callback fails is the restoring write.
				restoring = true
				throw error
			}
			return done
		})
		assert.equal(value, done)
		exit = 'returned'
	} catch (error) {
		if (error instanceof AggregateError) exit = 'aggregate'
		else if (String(error.message).startsWith('Invalid saved word')) exit = 'invalidSaved'
		else exit = 'original'
	}
	return `${exit},${storage}`
}

for (let i = 0; i < perDomain; i++) {
	const scenario = {
		initial: genWord(),
		initialValid: !chance(0.08),
		invalidWord: pick(INVALID_WORDS),
		writes: Array.from({ length: int(5) }, () => ({ word: genWord(), fault: pick(['o', 'o', 'o', 'r', 'd']) })),
		runFails: chance(0.5),
		restore: pick(['o', 'o', 'r', 'd']),
		rejectByThrow: chance(0.5),
		upper: chance(0.5),
	}
	const query = [
		'W',
		scenario.initial,
		bit(scenario.initialValid),
		bit(scenario.runFails),
		scenario.restore,
		...scenario.writes.map(({ word, fault }) => `${word}:${fault}`),
	].join(',')
	cases.push({
		domain: 'rollback',
		query,
		input: {
			...scenario,
			initial: String(scenario.initial),
			writes: scenario.writes.map(({ word, fault }) => `${word}:${fault}`),
		},
		actual: await runRollback(scenario),
	})
}

/** @type {string[]} */
let answers = []

before(() => {
	const binary = buildOracle(here, 'transition-spec')
	const run = spawnSync(binary, { input: `${cases.map(({ query }) => query).join('\n')}\n`, maxBuffer: 1 << 28 })
	assert.equal(run.status, 0, `transition-spec exited with ${run.status}: ${run.stderr}`)
	answers = run.stdout.toString('utf8').split('\n').slice(0, -1)
	assert.equal(answers.length, cases.length, 'transition-spec must answer every query')
})

describe(`Lean transition-spec oracle vs TEVM JavaScript (seed ${seed})`, () => {
	const domains = [...new Set(cases.map(({ domain }) => domain))]
	for (const domain of domains) {
		const indexes = cases.flatMap((entry, index) => (entry.domain === domain ? [index] : []))
		it(`${domain}: ${indexes.length} cases agree`, () => {
			for (const index of indexes) {
				const { actual, input, query } = cases[index]
				assert.equal(
					actual,
					answers[index],
					`${domain} case ${index} disagrees\ninput: ${JSON.stringify(input)}\nquery: ${query}\nlean: ${answers[index]}\njs:   ${actual}`,
				)
			}
		})
	}
	it('runs at least 10,000 differential state-transition vectors', () => {
		if (process.env.TRANSITION_SPEC_CASES === undefined) assert.ok(cases.length >= 10_000, `only ${cases.length} cases`)
		console.log(`differential cases: ${cases.length}`)
	})
	it('reaches every modeled outcome', () => {
		const seen = (domain) =>
			new Set(cases.filter((entry) => entry.domain === domain).map(({ actual }) => actual.split(',')[0]))
		assert.deepEqual([...seen('response')].sort(), ['fault', 'result', 'rpcError'])
		assert.deepEqual([...seen('rollback')].sort(), ['aggregate', 'invalidSaved', 'original', 'returned'])
		const polls = cases.filter((entry) => entry.domain === 'poller').flatMap(({ actual }) => actual.split(','))
		assert.ok(
			polls.some((poll) => poll === 'e'),
			'a poll that emits nothing',
		)
		assert.ok(
			polls.some((poll) => poll.split('.').length === 64),
			'a poll that emits the full replay bound',
		)
		assert.ok(
			polls.every((poll) => poll.split('.').length <= 64),
			'no poll exceeds the replay bound',
		)
	})
})
