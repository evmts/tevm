import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compareNormalizedTraces, compareTraceFiles, normalizeTraceDocument } from './trace-tools.mjs'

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

test('normalizes the contiguous PUSH, DUP, SWAP and LOG families across five input representations', () => {
	const names = [
		...Array.from({ length: 33 }, (_, i) => `PUSH${i}`),
		...Array.from({ length: 16 }, (_, i) => `DUP${i + 1}`),
		...Array.from({ length: 16 }, (_, i) => `SWAP${i + 1}`),
		...Array.from({ length: 5 }, (_, i) => `LOG${i}`),
	]
	for (const [offset, opName] of names.entries()) {
		const op = 0x5f + offset
		const inputs = [
			{ op },
			{ op: String(op) },
			{ op: `0x${op.toString(16)}` },
			{ op: opName.toLowerCase() },
			{ opName },
		]
		const { steps } = normalizeTraceDocument({ steps: inputs })
		assert.deepEqual(
			steps.map(({ op, opName }) => [op, opName]),
			inputs.map(() => [op, opName]),
			opName,
		)
	}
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

test('compares JSONL trace files', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	const actual = join(dir, 'actual.jsonl')
	const reference = join(dir, 'reference.jsonl')
	const out = join(dir, 'diff.json')
	const line =
		'{"pc":0,"op":96,"gas":"0x1","gasCost":"0x3","memSize":0,"stack":[],"returnData":"0x","depth":1,"refund":0,"opName":"PUSH1"}\n'
	writeFileSync(actual, line)
	writeFileSync(reference, line)

	const result = compareTraceFiles({ actualFile: actual, referenceFile: reference, outFile: out })

	assert.equal(result.status, 'passed')
	assert.equal(JSON.parse(readFileSync(out, 'utf8')).status, 'passed')
})

test('compares zero-step trace summaries', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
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

test('missing reference writes skipped/no-coverage result', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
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

// Each letter fixes both varying fields. Distinct letters can disagree on gas,
// stack, or both, in which case gas is earlier in the normalized step.
const alphabet = {
	a: { gas: '0x0', stack: [] },
	b: { gas: '0x0', stack: ['0x1'] },
	c: { gas: '0x1', stack: [] },
	d: { gas: '0x1', stack: ['0x1'] },
}

const traceCases = () => {
	const words = ['']
	let level = ['']
	for (let length = 1; length <= 3; length++) {
		level = level.flatMap((word) => Object.keys(alphabet).map((letter) => word + letter))
		words.push(...level)
	}
	return words.flatMap((word) =>
		[undefined, false, true].map((pass) => ({
			word,
			pass,
			trace: normalizeTraceDocument({
				steps: Array.from(word, (letter, pc) => ({ pc, op: 'ADD', ...alphabet[letter] })),
				summary: pass === undefined ? {} : { pass },
			}),
		})),
	)
}

// HostSpec.TraceComparison.step_iff characterizes the index by equal prefixes.
// Find the longest common prefix from the end, without scanning object keys.
const expectedDivergence = (left, right) => {
	if (left.word === right.word) {
		if (left.pass === right.pass) return null
		return { index: 'summary', field: 'pass', actual: left.pass ?? null, reference: right.pass ?? null }
	}
	let index = Math.min(left.word.length, right.word.length)
	while (left.word.slice(0, index) !== right.word.slice(0, index)) index--
	const a = alphabet[left.word[index]]
	const b = alphabet[right.word[index]]
	if (!a || !b) {
		return {
			index,
			field: 'length',
			actual: left.trace.steps[index] ?? null,
			reference: right.trace.steps[index] ?? null,
		}
	}
	const field = a.gas === b.gas ? 'stack' : 'gas'
	return { index, field, actual: a[field], reference: b[field] }
}

test('finds the first difference for every ordered pair of short traces and optional pass flags', () => {
	const actualCases = traceCases()
	const referenceCases = traceCases()
	assert.equal(actualCases.length, 255) // (1 + 4 + 16 + 64) words × 3 summaries
	for (const left of actualCases) {
		for (const right of referenceCases) {
			const firstDivergence = expectedDivergence(left, right)
			const result = compareNormalizedTraces({ actual: left.trace, reference: right.trace })
			assert.deepEqual(
				result,
				{
					format: 'eip3155',
					status: firstDivergence === null ? 'passed' : 'failed',
					actualSteps: left.word.length,
					referenceSteps: right.word.length,
					comparedSteps: Math.min(left.word.length, right.word.length),
					firstDivergence,
				},
				`${left.word}/${left.pass} vs ${right.word}/${right.pass}`,
			)
		}
	}
})

const checkCli = (args, expectedStatus) => {
	const script = join(import.meta.dirname, 'trace-tools.mjs')
	const { status, stderr, error } = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
	assert.ifError(error)
	assert.equal(status, expectedStatus, stderr)
	return stderr
}

test('round-trips structLogs through JSONL and JSON and reports missing storage before summary changes', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const input = join(dir, 'trace.json')
	const actual = join(dir, 'converted', 'actual.jsonl')
	const reference = join(dir, 'reference.json')
	const report = join(dir, 'comparison.json')
	const storage = { '0x00': '0x01' }
	const log = {
		pc: 12,
		op: 'sstore',
		gas: '9007199254740993',
		gasCost: '0x000A',
		stack: ['0x0000', ((1n << 256n) - 1n).toString()],
		memory: ['0x00AA', '00BB'],
		returnData: '00FF',
		storage,
	}
	const result = { structLogs: [log], failed: true, returnValue: '00AA', gas: '0x0000' }
	writeFileSync(input, JSON.stringify({ result }))
	checkCli(['convert', `--input=${input}`, `--out=${actual}`], 0)

	const step = {
		pc: 12,
		op: 0x55,
		opName: 'SSTORE',
		gas: '0x20000000000001',
		gasCost: '0xa',
		stack: ['0x0', `0x${'f'.repeat(64)}`],
		memory: '0x00aa00bb',
		memSize: 4,
		returnData: '0x00ff',
		storage,
		depth: 0,
		refund: 0,
		error: null,
	}
	const summary = { output: '0x00aa', gasUsed: '0x0', pass: false }
	const lines = readFileSync(actual, 'utf8').trimEnd().split('\n')
	assert.deepEqual(
		lines.map((line) => JSON.parse(line)),
		[step, summary],
	)
	checkCli(['convert', `--input=${actual}`, `--out=${reference}`, '--format=json'], 0)
	const document = JSON.parse(readFileSync(reference, 'utf8'))
	assert.deepEqual(document, { format: 'eip3155', traces: [step], summary })

	const compare = ['compare', `--actual=${actual}`, `--reference=${reference}`, `--out=${report}`]
	checkCli(compare, 0)
	assert.equal(JSON.parse(readFileSync(report, 'utf8')).status, 'passed')
	delete document.traces[0].storage
	document.summary.pass = true
	writeFileSync(reference, JSON.stringify(document))
	checkCli(compare, 1)
	assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')).firstDivergence, {
		index: 0,
		field: 'storage',
		actual: storage,
		reference: null,
	})
})

test('distinguishes missing required files, empty comparisons and summary-only evidence', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-eip3155-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const actualFile = join(dir, 'actual.jsonl')
	const referenceFile = join(dir, 'reference.json')
	const outFile = join(dir, 'report.json')
	writeFileSync(actualFile, ' \n')
	const args = ['compare', `--actual=${actualFile}`, `--reference=${referenceFile}`, `--out=${outFile}`]
	const stderr = checkCli([...args, '--require-files=true'], 1)
	const missing = JSON.parse(readFileSync(outFile, 'utf8'))
	assert.match(stderr, /trace file is missing/)
	assert.equal(missing.reason, stderr.trim())
	assert.equal(missing.coverage, 'none')

	// A no-coverage artifact may contain metadata shaped like steps.
	writeFileSync(referenceFile, JSON.stringify({ coverage: 'none', steps: [{ pc: 0, op: 'STOP' }] }))
	const empty = compareTraceFiles({ actualFile, referenceFile, outFile })
	assert.equal(empty.status, 'skipped')
	assert.equal(empty.coverage, 'none')
	assert.equal(empty.actualSteps, 0)
	assert.equal(empty.referenceSteps, 0)
	assert.deepEqual(JSON.parse(readFileSync(outFile, 'utf8')), empty)

	writeFileSync(referenceFile, '{"pass":false}\n')
	const summary = compareTraceFiles({ actualFile, referenceFile })
	assert.equal(summary.status, 'failed')
	assert.deepEqual(summary.firstDivergence, { index: 'summary', field: 'pass', actual: null, reference: false })
})
