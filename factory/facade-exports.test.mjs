import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const source = readFileSync(new URL('../.agents/uphill/metrics/architecture.ts', import.meta.url), 'utf8')
const targets = {
	import: { types: './actions/index.d.ts', default: './actions/index.js' },
	require: { types: './actions/index.d.cts', default: './actions/index.cjs' },
}

test('the facade metric checks every declared file without substituting index.js', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-exports-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const facade = join(root, 'tevm')
	mkdirSync(join(facade, 'actions'), { recursive: true })
	writeFileSync(join(facade, 'package.json'), JSON.stringify({ exports: { './actions': targets } }))
	const metrics = join(root, 'metrics')
	const check = () => {
		writeFileSync(metrics, '')
		execFileSync(process.execPath, ['--input-type=module'], {
			input: stripTypeScriptTypes(source),
			cwd: root,
			env: { UPHILL_METRICS: metrics },
		})
		return readFileSync(metrics, 'utf8')
	}
	for (const files of Object.values(targets)) {
		for (const file of Object.values(files)) writeFileSync(join(facade, file), '')
	}
	assert.match(check(), /"\.\/actions" pass/)
	for (const [condition, files] of Object.entries(targets)) {
		for (const [branch, file] of Object.entries(files)) {
			rmSync(join(facade, file))
			const report = check()
			assert.match(report, /"\.\/actions" fail/)
			assert.ok(report.includes(`${condition}.${branch}`))
			assert.ok(report.includes(file))
			writeFileSync(join(facade, file), '')
		}
	}
})
