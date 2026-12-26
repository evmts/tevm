import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkParity, parseOptions, readWorkloads, writeReport } from './runner.mjs'

test('every balance and storage result contributes to warm and cold parity', async () => {
	for (const [name, workload] of Object.entries(readWorkloads('sender', 'contract', 'slot'))) {
		const sample = (first) => {
			const values = [first, '0x2']
			return workload({ request: async () => values.shift() }, 1, 2)
		}
		const reference = await sample('0x1')
		const different = await sample('0x0')
		assert.deepEqual(reference, ['0x1', '0x2'])
		for (const mode of ['warm', 'cold']) {
			const parity = { checks: 0, mismatches: [] }
			checkParity(parity, ['raw', 'local'], mode, name, 1, { raw: reference.join(','), local: different.join(',') })
			assert.equal(parity.mismatches.length, 1)
			assert.ok(parity.mismatches[0].startsWith(`${mode} ${name}`))
		}
	}
})

test('rejects invalid quantities, missing arguments and an empty measurement', () => {
	for (const flag of ['--ops', '--rounds', '--cold-rounds']) {
		for (const value of ['-1', '1.5', 'x', 'NaN', 'Infinity', '', '9007199254740992', '--quick']) {
			assert.throws(() => parseOptions([flag, value]), /integer/)
		}
		assert.throws(() => parseOptions([flag]), /integer/)
	}
	assert.throws(() => parseOptions(['--ops', '0']), /integer/)
	assert.throws(() => parseOptions(['--rounds', '0', '--cold-rounds', '0']), /round/)
	assert.throws(() => parseOptions(['--json']), /file/)
	assert.equal(parseOptions(['--rounds', '0']).coldRounds, 15)
	assert.equal(parseOptions(['--cold-rounds', '0', '--quick']).rounds, 6)
})

test('writes a report with missing parent directories', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'tevm-report-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const file = join(dir, 'artifacts', 'nested', 'bench.json')
	writeReport(file, { samples: 3 })
	assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { samples: 3 })
})
