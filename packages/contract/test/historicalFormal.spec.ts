import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { createContract } from '../src/createContract.js'

it('audits Lean laws and compares 27 optional-field rows with both action creators', { timeout: 60_000 }, () => {
	const lean = process.env['LEAN_BIN'] ?? 'lean'
	const source = fileURLToPath(new URL('./ActionLaws.lean', import.meta.url))
	const output = mkdtempSync(join(tmpdir(), 'contract-action-laws-'))
	let rows: number[][]
	try {
		const options = { encoding: 'utf8', timeout: 30_000 } as const
		expect(execFileSync(lean, ['--version'], options)).toMatch(/Lean \(version 4\.35\.0[,)]/)
		const model = readFileSync(source, 'utf8')
		const names = [...model.matchAll(/^theorem (\w+)/gm)].map((match) => match[1])
		expect(names.length).toBeGreaterThanOrEqual(13)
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
	expect(rows).toHaveLength(27)
	expect(new Set(rows.map(([a, c, n]) => `${a},${c},${n}`)).size).toBe(27)
	const addresses = [
		undefined,
		'0x0000000000000000000000000000000000000000',
		'0x0000000000000000000000000000000000000001',
	] as const
	const codes = [undefined, '0x', '0x6000'] as const
	for (const [ai, ci, n, expected] of rows) {
		expect([ai, ci, n].every((x) => x === 0 || x === 1 || x === 2)).toBe(true)
		const contract = createContract({
			humanReadableAbi: ['function probe() view', 'function record()'] as const,
			address: addresses[ai!],
			code: codes[ci!],
		})
		const args = Array.from({ length: n! }, () => 0n)
		for (const creator of [contract.read.probe, contract.write.record]) {
			const action = (creator as (...values: bigint[]) => object)(...args)
			const mask =
				(Object.hasOwn(action, 'address') ? 1 : 0) +
				(Object.hasOwn(action, 'to') ? 2 : 0) +
				(Object.hasOwn(action, 'code') ? 4 : 0) +
				(Object.hasOwn(action, 'args') ? 8 : 0)
			expect(mask).toBe(expected)
		}
	}
})
