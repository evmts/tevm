import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compileFunction } from 'node:vm'

const entry = fileURLToPath(new URL('./run.mjs', import.meta.url))
const runArgs = (...args) =>
	JSON.parse(
		execFileSync(process.execPath, [entry, ...args], {
			encoding: 'utf8',
			timeout: 10_000,
		}),
	)
const run = (request) => runArgs(JSON.stringify(request))
const deployExample = { method: 'deploy', bytecode: '0x600a600c600039600a6000f3602a60005260206000f3' }
const callExample = { method: 'call', bytecode: '0x602a60005260206000f3', calldata: '0x', gas: 100_000 }

test('deploys an in-memory EVM program and returns its opcode trace', () => {
	const result = run(deployExample)
	assert.equal(result.failed, false)
	assert.equal(result.returnValue, `0x${'2a'.padStart(64, '0')}`)
	assert.ok(typeof result.gasUsed === 'number' && result.gasUsed >= 21_000)
	assert.ok(['structLogs', 'disassembly'].includes(result.traceMode))
	assert.deepEqual(
		result.steps.map((step) => step.op),
		['PUSH1', 'PUSH1', 'MSTORE', 'PUSH1', 'PUSH1', 'RETURN'],
	)
	assert.match(result.address, /^0x[0-9a-f]{40}$/)
	assert.match(result.deploymentGasUsed, /^0x[0-9a-f]+$/)
})

test('executes runtime bytecode directly via call operation', () => {
	const result = run(callExample)
	assert.equal(result.failed, false)
	assert.equal(result.returnValue, `0x${'2a'.padStart(64, '0')}`)
	assert.deepEqual(
		result.steps.map((step) => step.op),
		['PUSH1', 'PUSH1', 'MSTORE', 'PUSH1', 'PUSH1', 'RETURN'],
	)
})

test('bounds input and refuses arbitrary methods', () => {
	assert.deepEqual(run({ method: 'evm_mine' }), { error: 'Choose a supported operation' })
	assert.deepEqual(run({ ...deployExample, gas: 250001 }), { error: 'Set a gas limit between 21000 and 250000' })
	assert.deepEqual(run({ ...deployExample, bytecode: '0xabc' }), { error: 'Enter up to 2048 bytes of hex bytecode' })
})

test('playground CLI checks argument count and length before parsing JSON', () => {
	const envelopeError = { error: 'Send one JSON request of up to 8192 characters' }
	assert.deepEqual(runArgs(), envelopeError)
	assert.deepEqual(runArgs('{', 'extra'), envelopeError)
	assert.deepEqual(runArgs('{'), { error: 'Enter valid JSON' })
	const atLimit = '{}'.padEnd(8192)
	assert.deepEqual(runArgs(atLimit), { error: 'Choose a supported operation' })
	assert.deepEqual(runArgs(`${atLimit} `), envelopeError)
})

test('executes arithmetic, storage, and revert presets cleanly', () => {
	const add = run({ method: 'call', bytecode: '0x600260280160005260206000f3', calldata: '0x', gas: 100_000 })
	assert.equal(add.failed, false)
	assert.equal(add.returnValue, `0x${'2a'.padStart(64, '0')}`)

	const storage = run({ method: 'call', bytecode: '0x602a60005560005460005260206000f3', calldata: '0x', gas: 100_000 })
	assert.equal(storage.failed, false)
	assert.equal(storage.returnValue, `0x${'2a'.padStart(64, '0')}`)

	const reverted = run({ method: 'call', bytecode: '0x60046000fd', calldata: '0x', gas: 100_000 })
	assert.equal(reverted.failed, true)
})

test('playground index.html CSP hashes match inline style and script blocks exactly', () => {
	const html = readFileSync(fileURLToPath(new URL('./index.html', import.meta.url)), 'utf8')
	const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
	const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
	assert.ok(style && script, 'expected inline style and script tags')
	const styleHash = createHash('sha256').update(style).digest('base64')
	const scriptHash = createHash('sha256').update(script).digest('base64')
	assert.ok(html.includes(`style-src 'sha256-${styleHash}'`), 'CSP style-src hash drifted')
	assert.ok(html.includes(`script-src 'sha256-${scriptHash}'`), 'CSP script-src hash drifted')
})

// The CLI has no exports. Run the whole file with empty argv and local stdout
// so we can exercise the same helpers without starting a native client.
const loadHelpers = compileFunction(
	`"use strict"; return (async () => {
${readFileSync(entry, 'utf8')}
return { request, disassemble, summarize }
})()`,
	['process', 'console'],
	{ filename: entry, lineOffset: -1 },
)
const { request, disassemble, summarize } = await loadHelpers({ argv: [] }, { log() {} })

test('playground request applies defaults and enforces inclusive gas and byte limits', () => {
	assert.throws(() => request(null), /Choose a supported operation/)
	assert.deepEqual(request({ method: 'call' }), { method: 'call', bytecode: '0x', calldata: '0x', gas: 100_000 })
	const bytecode = `0x${'aB'.repeat(2048)}`
	const calldata = `0x${'0F'.repeat(1024)}`
	const input = { method: 'deploy', bytecode, calldata, gas: 21_000 }
	for (const gas of [21_000, 250_000]) {
		assert.deepEqual(request({ ...input, gas, extra: true }), { ...input, gas })
	}
	for (const invalid of [`${bytecode}00`, ['0x01']]) {
		assert.throws(() => request({ ...input, bytecode: invalid }), /Enter up to 2048 bytes of hex bytecode/)
	}
	for (const invalid of [`${calldata}00`, '0x0', '0xgg', '00', ['0x01']]) {
		assert.throws(() => request({ ...input, calldata: invalid }), /Enter up to 1024 bytes of hex calldata/)
	}
	for (const gas of [20_999, 21_000.5, '21000', null]) {
		assert.throws(() => request({ ...input, gas }), /Set a gas limit between 21000 and 250000/)
	}
})

// Assemble known instructions instead of decoding the bytes a second time.
// Gas costs here describe only the playground's static estimate.
function assemble(instructions, gasLimit) {
	let hex = ''
	let spent = 0
	const steps = []
	for (const [encoding, op, gasCost] of instructions) {
		steps.push({ pc: hex.length / 2, op, gas: Math.max(0, gasLimit - spent), gasCost, depth: 1 })
		hex += encoding
		spent += gasCost
	}
	return { bytecode: `0x${hex}`, steps }
}

test('playground disassembly preserves instruction boundaries and prefix gas for all 40³ instruction triples', () => {
	// Each immediate looks like SSTORE. The final JUMPDEST exposes the third
	// instruction's width and cost, including saturation of the gas estimate.
	const instructions = [
		...Array.from({ length: 33 }, (_, n) => [`${(0x5f + n).toString(16)}${'55'.repeat(n)}`, `PUSH${n}`, 3]),
		['00', 'STOP', 0],
		['01', 'ADD', 3],
		['54', 'SLOAD', 2100],
		['55', 'SSTORE', 20_000],
		['f3', 'RETURN', 0],
		['fd', 'REVERT', 0],
		['0c', '0x0c', 3],
	]
	for (const first of instructions) {
		for (const second of instructions) {
			for (const third of instructions) {
				const { bytecode, steps } = assemble([first, second, third, ['5b', 'JUMPDEST', 3]], 21_000)
				assert.deepEqual(disassemble(bytecode, 21_000), { steps, truncated: false }, bytecode)
			}
		}
	}
})

test('playground disassembly only decodes DUP and SWAP outside PUSH32 data', () => {
	const stackOps = '808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f'
	const { steps } = disassemble(`0x7f${stackOps}${stackOps}a0`, 100_000)
	const names = ['DUP', 'SWAP'].flatMap((op) => Array.from({ length: 16 }, (_, i) => `${op}${i + 1}`))
	const expected = [[0, 'PUSH32'], ...names.map((name, i) => [33 + i, name]), [65, 'LOG0']]
	assert.deepEqual(steps.map(({ pc, op }) => [pc, op]), expected)
})

test('playground disassembly counts instructions, including a partial final PUSH, against the 256-step cap', () => {
	const prefix = `0x${'5b'.repeat(255)}`
	const gas = 100_000
	for (let width = 1; width <= 32; width++) {
		const opcode = (0x5f + width).toString(16)
		for (let length = 0; length <= width + 1; length++) {
			const { steps, truncated } = disassemble(prefix + opcode + '00'.repeat(length), gas)
			assert.equal(steps.length, 256)
			assert.deepEqual(steps.at(-1), { pc: 255, op: `PUSH${width}`, gas: gas - 255 * 3, gasCost: 3, depth: 1 })
			assert.equal(truncated, length > width, `PUSH${width} followed by ${length} bytes`)
		}
	}
})

test('playground trace summary preserves upstream truncation and returns only the first 256 projected steps', () => {
	const steps = Array.from({ length: 257 }, (_, pc) => ({ pc, op: 'ADD', gas: 3000 - 3 * pc, gasCost: 3, depth: 2 }))
	const outcomes = [
		{ gas: 21_000, failed: false, returnValue: '0x' },
		{ gas: 42_000, failed: true, returnValue: '0xdead' },
	]
	for (const count of [0, 255, 256, 257]) {
		const structLogs = steps.slice(0, count).map((step) => ({ ...step, stack: ['0x01'], memory: ['0xff'] }))
		for (const truncated of [undefined, false, true]) {
			for (const outcome of outcomes) {
				assert.deepEqual(summarize({ ...outcome, truncated, structLogs }), {
					gasUsed: outcome.gas,
					failed: outcome.failed,
					returnValue: outcome.returnValue,
					truncated: Boolean(truncated) || count === 257,
					steps: steps.slice(0, Math.min(count, 256)),
				})
			}
		}
	}
	assert.throws(() => summarize({ structLogs: {} }), /Trace unavailable/)
})
