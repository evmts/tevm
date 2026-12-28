import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compareNormalizedTraces, compareTraceFiles, normalizeTraceDocument, normalizeTraceStep, readNormalizedTrace, runCli } from './trace-tools.mjs'

test('normalizes Tevm structLogs to EIP-3155 fields', () => {
	const trace = normalizeTraceDocument({
		gas: '0x3',
		failed: false,
		returnValue: '0x40',
		structLogs: [
			{
				pc: 0,
				op: 'PUSH1',
				gas: 10n,
				gasCost: 3n,
				stack: [],
				depth: 1,
			},
		],
	})

	assert.deepEqual(trace.steps[0], {
		pc: 0,
		op: 96,
		gas: '0xa',
		gasCost: '0x3',
		memSize: 0,
		stack: [],
		returnData: '0x',
		depth: 1,
		refund: 0,
		error: null,
		opName: 'PUSH1',
	})
	assert.deepEqual(trace.summary, {
		output: '0x40',
		gasUsed: '0x3',
		pass: true,
	})
})

test('reports first EIP-3155 divergence', () => {
	const actual = normalizeTraceDocument([{ pc: 0, opName: 'PUSH1', gas: '0x2', gasCost: '0x3' }])
	const reference = normalizeTraceDocument([{ pc: 0, opName: 'PUSH1', gas: '0x1', gasCost: '0x3' }])
	const result = compareNormalizedTraces({ actual, reference })

	assert.equal(result.status, 'failed')
	assert.deepEqual(result.firstDivergence, {
		index: 0,
		field: 'gas',
		actual: '0x2',
		reference: '0x1',
	})
})

test('reports final summary divergence after matching steps', () => {
	const actual = normalizeTraceDocument([
		{ pc: 0, opName: 'STOP', gas: '0x2', gasCost: '0x0' },
		{ output: '0x01', gasUsed: '0x2', pass: true },
	])
	const reference = normalizeTraceDocument([
		{ pc: 0, opName: 'STOP', gas: '0x2', gasCost: '0x0' },
		{ output: '0x02', gasUsed: '0x2', pass: true },
	])
	const result = compareNormalizedTraces({ actual, reference })

	assert.equal(result.status, 'failed')
	assert.deepEqual(result.firstDivergence, {
		index: 'summary',
		field: 'output',
		actual: '0x01',
		reference: '0x02',
	})
})

test('normalizes numeric string opcodes and opcode aliases canonically', () => {
	const trace = normalizeTraceDocument([
		{ pc: 0, op: '0x60', gas: '0x2', gasCost: '0x3' },
		{ pc: 1, op: 'SHA3', gas: '0x1', gasCost: '0x1' },
		{ pc: 2, op: 'DIFFICULTY', gas: '0x1', gasCost: '0x1' },
	])

	assert.equal(trace.steps[0].op, 96)
	assert.equal(trace.steps[0].opName, 'PUSH1')
	assert.equal(trace.steps[1].opName, 'KECCAK256')
	assert.equal(trace.steps[2].opName, 'PREVRANDAO')
})

test('normalizes nested trace artifacts without treating metadata as opcodes', () => {
	const trace = normalizeTraceDocument({
		suite: 'general-state-tests',
		traces: [
			{
				id: 'upstream-vector',
				trace: {
					structLogs: [{ pc: 1, op: 'ADD', gas: '0x4', gasCost: '0x3', depth: 1, stack: ['0x1', '0x2'] }],
				},
			},
		],
	})

	assert.equal(trace.steps.length, 1)
	assert.equal(trace.steps[0].opName, 'ADD')
})

test('compares JSONL trace files', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const actual = join(dir, 'actual.jsonl')
	const reference = join(dir, 'reference.jsonl')
	const out = join(dir, 'diff.json')
	const line = '{"pc":0,"op":96,"gas":"0x1","gasCost":"0x3","memSize":0,"stack":[],"returnData":"0x","depth":1,"refund":0,"opName":"PUSH1"}\n'
	writeFileSync(actual, line)
	writeFileSync(reference, line)

	const result = compareTraceFiles({ actualFile: actual, referenceFile: reference, outFile: out })

	assert.equal(result.status, 'passed')
	assert.equal(JSON.parse(readFileSync(out, 'utf8')).status, 'passed')
})

test('compares zero-step trace summaries', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const actual = join(dir, 'actual.jsonl')
	const reference = join(dir, 'reference.jsonl')
	writeFileSync(actual, '{"output":"0x01","gasUsed":"0x2","pass":true}\n')
	writeFileSync(reference, '{"output":"0x02","gasUsed":"0x2","pass":true}\n')

	const result = compareTraceFiles({ actualFile: actual, referenceFile: reference })

	assert.equal(result.status, 'failed')
	assert.deepEqual(result.firstDivergence, {
		index: 'summary',
		field: 'output',
		actual: '0x01',
		reference: '0x02',
	})
})

test('missing reference writes skipped/no-coverage result', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const out = join(dir, 'diff.json')
	const result = compareTraceFiles({
		actualFile: join(dir, 'actual.jsonl'),
		referenceFile: join(dir, 'reference.jsonl'),
		outFile: out,
	})

	assert.equal(result.status, 'skipped')
	assert.equal(result.coverage, 'none')
	assert.equal(result.synthetic, false)
	assert.equal(JSON.parse(readFileSync(out, 'utf8')).status, 'skipped')
})

const stop = { pc: 0, op: 'STOP' }
const transaction = (fields = {}) => ({ trace: { structLogs: [stop], failed: false, returnValue: '01', gas: 3, ...fields } })

test('compares each transaction before the next step and retains execution boundaries', () => {
	const reference = normalizeTraceDocument({ traces: [transaction(), transaction()] })
	for (const [field, change] of [['pass', { failed: true }], ['output', { returnValue: '00' }], ['gasUsed', { gas: 4 }]]) {
		const actual = normalizeTraceDocument({ traces: [transaction(change), transaction({ structLogs: [] })] })
		const { firstDivergence } = compareNormalizedTraces({ actual, reference })
		assert.equal(firstDivergence.transaction, 0)
		assert.equal(firstDivergence.field, field)
	}
	const actual = normalizeTraceDocument({ traces: [transaction({ structLogs: [stop, stop] }), transaction({ structLogs: [] })] })
	assert.equal(compareNormalizedTraces({ actual, reference }).firstDivergence.field, 'length')
	assert.deepEqual(normalizeTraceDocument({ traces: [transaction()] }), normalizeTraceDocument(transaction()))
})

test('a skipped transaction cannot hide a divergence before or after it', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const actual = join(dir, 'actual.json')
	const reference = join(dir, 'reference.json')
	const out = join(dir, 'diff.json')
	const compare = (...flags) => runCli(['compare', `--actual=${actual}`, `--reference=${reference}`, `--out=${out}`, ...flags])
	const report = () => JSON.parse(readFileSync(out, 'utf8'))
	writeFileSync(reference, JSON.stringify({ traces: [transaction(), transaction()] }))
	for (const index of [0, 1]) {
		const traces = [transaction(), transaction()]
		traces[1 - index] = { status: 'skipped' }
		writeFileSync(actual, JSON.stringify({ traces }))
		assert.equal(compare(), 0)
		assert.equal(compare('--require-files=true'), 1)
		assert.equal(report().status, 'skipped')
		assert.equal(report().coverage, 'none')
		traces[index] = transaction({ gas: 4 })
		writeFileSync(actual, JSON.stringify({ traces }))
		assert.equal(compare(), 1)
		assert.equal(report().status, 'failed')
		assert.deepEqual(report().firstDivergence, {
			transaction: index,
			index: 'summary',
			field: 'gasUsed',
			actual: '0x4',
			reference: '0x3',
		})
	}
})

test('a reference skip preserves batch summary and transaction count failures', () => {
	const reference = normalizeTraceDocument({ traces: [{ coverage: 'none' }, transaction()], summary: { gas: 3 } })
	for (const [traces, field] of [
		[[transaction(), transaction()], 'gasUsed'],
		[[transaction(), transaction(), transaction()], 'transactions'],
	]) {
		const actual = normalizeTraceDocument({ traces, summary: { gas: 4 } })
		const result = compareNormalizedTraces({ actual, reference })
		assert.equal(result.status, 'failed')
		assert.equal(result.firstDivergence.field, field)
	}
})

test('round-trips nested outcomes through JSON and refuses lossy JSONL conversion', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const input = join(dir, 'input.json')
	const out = join(dir, 'output.json')
	const document = { traces: [transaction(), transaction({ failed: true, structLogs: [] })], summary: { fork: 'Osaka' } }
	writeFileSync(input, JSON.stringify(document))
	const command = ['convert', `--input=${input}`, `--out=${out}`]
	assert.throws(() => runCli(command), /JSONL/)
	runCli([...command, '--format=json'])
	assert.deepEqual(readNormalizedTrace(out), normalizeTraceDocument(document))
	const changed = normalizeTraceDocument({ ...document, traces: [transaction(), transaction({ structLogs: [] })] })
	assert.equal(compareNormalizedTraces({ actual: readNormalizedTrace(out), reference: changed }).firstDivergence.transaction, 1)
})

test('a skipped trace with fork metadata never proves execution, even after conversion', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const actualFile = join(dir, 'actual.json')
	const referenceFile = join(dir, 'reference.jsonl')
	writeFileSync(actualFile, JSON.stringify({ status: 'skipped', coverage: 'none', fork: 'Osaka' }))
	runCli(['convert', `--input=${actualFile}`, `--out=${referenceFile}`])
	for (const input of [{ coverage: 'none', fork: 'Osaka' }, { structLogs: [stop] }]) {
		writeFileSync(actualFile, JSON.stringify(input))
		const result = compareTraceFiles({ actualFile, referenceFile })
		assert.equal(result.status, 'skipped')
		assert.equal(result.coverage, 'none')
	}
})

test('CLZ and valid opcode families normalize without accepting out-of-range names', () => {
	for (const op of ['CLZ', 30, '0x1e']) assert.equal(normalizeTraceStep({ op }).opName, 'CLZ')
	for (const op of ['PUSH0', 'PUSH1', 'PUSH32', 'DUP1', 'DUP16', 'SWAP1', 'SWAP16', 'LOG0', 'LOG4']) {
		assert.equal(normalizeTraceStep({ op }).opName, op)
	}
	for (const op of ['PUSH33', 'DUP0', 'DUP17', 'SWAP0', 'SWAP17', 'LOG5']) {
		assert.throws(() => normalizeTraceStep({ op }), /opcode/)
		assert.throws(() => normalizeTraceStep({ opName: op, op: 128 }), /opcode/)
	}
})

test('storage comparison ignores insertion order but retains slot values and stack order', () => {
	const trace = (storage, stack = [1, 2]) => normalizeTraceDocument([{ ...stop, storage, stack }])
	const reference = trace({ '0xa': '01', '0xb': '02' })
	const compare = (actual) => compareNormalizedTraces({ actual, reference }).firstDivergence
	assert.equal(compare(trace({ '0xb': '02', '0xa': '01' })), null)
	assert.equal(compare(trace({ '0xb': '03', '0xa': '01' })).field, 'storage')
	assert.equal(compare(trace({ '0xa': '01', '0xb': '02' }, [2, 1])).field, 'stack')
})
