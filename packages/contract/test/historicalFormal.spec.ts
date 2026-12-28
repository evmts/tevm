import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { createContract } from '../src/createContract.js'
import { archived, legacy, wrapper } from './metadataFactories.js'

it('audits Lean laws and compares 81 metadata combinations across historical and current creators', {
	timeout: 60_000,
}, () => {
	const lean = process.env['LEAN_BIN'] ?? 'lean'
	const source = fileURLToPath(new URL('./ActionLaws.lean', import.meta.url))
	const output = mkdtempSync(join(tmpdir(), 'contract-action-laws-'))
	let rows: number[][]
	try {
		const options = { encoding: 'utf8', timeout: 30_000 } as const
		expect(execFileSync(lean, ['--version'], options)).toMatch(/Lean \(version 4\.35\.0[,)]/)
		const model = readFileSync(source, 'utf8')
		const names = [...model.matchAll(/^theorem (\w+)/gm)].map((match) => match[1])
		expect(names.length).toBeGreaterThanOrEqual(20)
		const audit = join(output, 'Audit.lean')
		writeFileSync(audit, [model, ...names.map((name) => `#print axioms ${name}`), ''].join('\n'))
		const reports = execFileSync(lean, ['-R', output, '-DwarningAsError=true', audit], options).trim().split('\n')
		expect(reports).toHaveLength(names.length)
		for (const [i, report] of reports.entries()) {
			expect(report.startsWith(`'${names[i]}' `)).toBe(true)
			if (report.endsWith('does not depend on any axioms')) continue
			const axioms = report.match(/depends on axioms: \[(.*)\]$/)?.[1]?.split(', ')
			expect(axioms?.every((name) => ['propext', 'Classical.choice', 'Quot.sound'].includes(name))).toBe(true)
		}
		rows = execFileSync(lean, ['--run', source], { encoding: 'utf8', timeout: 30_000 })
			.trim()
			.split('\n')
			.map((line) => line.split(',').map(Number))
	} finally {
		rmSync(output, { recursive: true, force: true })
	}
	expect(rows).toHaveLength(81)
	expect(new Set(rows.map(([a, c, n, , b]) => `${a},${c},${n},${b}`)).size).toBe(81)
	const addresses = [
		undefined,
		'0x0000000000000000000000000000000000000000',
		'0x0000000000000000000000000000000000000001',
	] as const
	const codes = [undefined, '0x', '0x6000'] as const
	const mask = (action: object) =>
		['address', 'to', 'code', 'args', 'bytecode', 'deployedBytecode'].reduce(
			(m, k, i) => m + (Object.hasOwn(action, k) ? 2 ** i : 0),
			0,
		)
	for (const [ai, ci, n, expected, bi, fixed, inverted, event, fields] of rows) {
		expect([ai, ci, n, bi].every((x) => x === 0 || x === 1 || x === 2)).toBe(true)
		const contract = createContract({
			humanReadableAbi: ['function probe() view', 'function record()', 'event Change()'] as const,
			address: addresses[ai!],
			code: codes[ci!],
			bytecode: codes[bi!],
			deployedBytecode: codes[ci!],
		})
		const args = Array.from({ length: n! }, () => 0n)
		for (const creator of [contract.read.probe, contract.write.record]) {
			expect(mask(creator)).toBe(fields)
			const action = (creator as (...values: bigint[]) => object)(...args)
			expect(mask(action)).toBe(expected)
		}
		const params = {
			methods: contract.abi.filter((item) => item.type === 'function'),
			address: addresses[ai!],
			bytecode: codes[bi!],
			deployedBytecode: codes[ci!],
		}
		expect(mask(legacy.old.read(params)['probe']!(...args))).toBe(inverted)
		expect(mask(legacy.fixed.read(params)['probe']!(...args))).toBe(fixed)
		expect(mask(legacy.fixed.write(params)['record']!(...args))).toBe(fixed)
		expect(mask(contract.events.Change({}))).toBe(event)
		if (ai === 0 && n === 0) {
			const input = { ...params, name: 'Sample', humanReadableAbi: ['event Change()'] }
			const before = wrapper.old(input).events['Change']!({})
			const after = wrapper.fixed(input).events['Change']!({})
			const direct = archived.runtime.event({ ...input, abi: contract.abi })['Change']!({})
			// Early versions emitted own properties with undefined values.
			const visible = (obj: object) => mask(Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)))
			expect(visible(before)).toBe(event! % 32)
			expect(visible(after)).toBe(event)
			expect(visible(direct)).toBe(event)
		}
	}
})
