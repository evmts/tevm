import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { NativeNode } from '@evmts/zevm'
import { bundleForNode } from '../src/bundle.mjs'
import { createAssert } from '../src/assert.js'
import { extractSamples } from '../src/samples.mjs'
import { createTraceStore } from '../src/trace-store.js'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const repo = resolve(process.env.TEVM_REPO ?? join(root, '../..'))
const samples = extractSamples(join(repo, 'sites/core/pages'))
let execute
let module
const run = (code, options) => execute(code, { module, fetch: () => Promise.reject(new Error('offline')), ...options })

before(async () => {
	const outfile = join(root, '.build/test-execute.mjs')
	await bundleForNode(repo, outfile)
	;({ execute } = await import(pathToFileURL(outfile)))
	module = await WebAssembly.compile(readFileSync(join(root, 'node_modules/@evmts/zevm/src/zevm.wasm')))
})

test('every offline sample passes on WASM, unedited', async () => {
	assert.equal(samples.length, 14)
	const failed = []
	for (const { id, code } of samples) if (!(await run(code)).ok) failed.push(id)
	assert.deepEqual(failed, ['guides/forking#1'])
})

test('native ZEVM answers the same requests with the same results', async () => {
	// Wall-clock time feeds the timestamp, and the timestamp feeds the block hash.
	const clock = new Set(['timestamp', 'blockTimestamp', 'blockHash', 'hash', 'parentHash'])
	const strip = (value) => JSON.parse(JSON.stringify(value, (key, entry) => (clock.has(key) ? undefined : entry)))
	let compared = 0
	for (const { id, code } of samples.filter(({ id }) => id !== 'guides/forking#1')) {
		const { rpc } = await run(code)
		const engines = new Map()
		for (const { engine, request, response } of rpc) {
			if (!engines.has(engine)) engines.set(engine, new NativeNode({ chainId: 31337 }))
			// A dumped state blob embeds block times, so it is only checked for shape.
			const native = JSON.parse(engines.get(engine).rpc(JSON.stringify(request)))
			if (request.method === 'anvil_dumpState') assert.match(native.result, /^0x[0-9a-f]+$/)
			else assert.deepEqual(strip(native), strip(response), `${id} ${request.method}`)
			compared += 1
		}
		for (const node of engines.values()) node.close()
	}
	assert.ok(compared > 40, `compared ${compared}`)
})

test('a wrong expectation fails and names its line and both values', async () => {
	const { code } = samples.find(({ id }) => id === 'getting-started#2')
	const result = await run(code.replace('42n', '43n'))
	assert.equal(result.ok, false)
	assert.equal(result.error.name, 'AssertionError')
	assert.equal(result.error.line, 17)
	assert.deepEqual(result.checks.at(-1), { ok: false, operator: 'equal', actual: '42n', expected: '43n', line: 17 })
})

test('changing the bytecode changes the answer', async () => {
	const { code } = samples.find(({ id }) => id === 'getting-started#2')
	const result = await run(code.replace('f3602a', 'f36063').replace('42n', '99n'))
	assert.equal(result.ok, true)
})

test('broken code is reported, not thrown', async () => {
	assert.match((await run('const = 1')).error.message, /Unexpected token|Error transforming/)
	assert.match((await run("import x from 'left-pad'\nx()")).error.message, /'left-pad' is not available/)
	assert.equal((await run('const a: number = 1\nmissing(a)')).error.line, 2)
})

test('stepping replays the chosen execution without changing the sample', async () => {
	const { code } = samples.find(({ id }) => id === 'getting-started#2')
	const plain = await run(code)
	let trace
	const replay = await run(code, { traceAt: 1, onTrace: (response) => (trace = response) })
	const values = ({ checks }) => checks
	assert.deepEqual(values(replay), values(plain))
	assert.deepEqual(
		replay.rpc.map(({ request, response }) => [request.method, response.result?.blockNumber]),
		plain.rpc.map(({ request, response }) => [request.method, response.result?.blockNumber]),
	)
	const call = plain.rpc.find(({ request }) => request.method === 'eth_call')
	assert.equal(trace.result.returnValue, call.response.result)
	assert.deepEqual(
		trace.result.structLogs.map(({ op }) => op),
		['PUSH1', 'PUSH1', 'MSTORE', 'PUSH1', 'PUSH1', 'RETURN'],
	)
})

test('a step frame matches the full trace at the ends, middle and out of range', () => {
	const structLogs = Array.from({ length: 100 }, (_, pc) => ({ pc, op: 'JUMPDEST', gas: 100 - pc, gasCost: 1, depth: 1, stack: ['a', 'b'] }))
	const store = createTraceStore({ result: { structLogs, failed: false, returnValue: '0x' } })
	for (const [asked, step] of [[0, 0], [50, 50], [99, 99], [-5, 0], [1e9, 99], [Number.NaN, 0]]) {
		const frame = store.frame(asked)
		assert.equal(frame.step, step)
		assert.equal(frame.rows.length, 15)
		assert.equal(frame.rows.find((row) => row.step === step).pc, structLogs[step].pc)
		assert.deepEqual(frame.stack, ['b', 'a'])
	}
	assert.equal(createTraceStore({ result: { structLogs: [] } }).frame(0), undefined)
	assert.equal(createTraceStore({ error: { message: 'no' } }).error, 'no')
})

test('the page assert agrees with node:assert/strict', async () => {
	const page = createAssert()
	const cyclic = {}
	cyclic.self = cyclic
	const values = [0, -0, 1, 1n, '1', '', null, undefined, Number.NaN, [], [1], {}, { a: 1 }, { a: 1n }, { a: undefined }, new Map([[1, 2]]), new Date(0), cyclic]
	const outcome = (work) => {
		try {
			work()
			return 'pass'
		} catch (error) {
			return error.name
		}
	}
	for (const a of values) {
		assert.equal(outcome(() => page(a)), outcome(() => assert(a)))
		for (const b of values)
			for (const operator of ['equal', 'notEqual', 'deepEqual', 'notDeepEqual']) {
				if (a === cyclic && b === cyclic && operator.includes('eep')) continue
				assert.equal(outcome(() => page[operator](a, b)), outcome(() => assert[operator](a, b)), `${operator} ${typeof a} ${typeof b}`)
			}
	}
	const fails = async () => {
		throw new TypeError('bad input')
	}
	await page.rejects(fails, /bad input/)
	await page.rejects(fails, TypeError)
	await page.rejects(fails, { name: 'TypeError' })
	await assert.rejects(() => page.rejects(fails, /other/), { name: 'AssertionError' })
	await assert.rejects(() => page.rejects(async () => {}), { name: 'AssertionError' })
})
