// Run every documentation sample in Node against the tevm installed in <dir>.
// usage: node bench/node-baseline.mjs <pagesDir> <dirWithNodeModules>
import { spawnSync } from 'node:child_process'
import { collectSamples } from '../src/samples.mjs'

const [pages, cwd] = process.argv.slice(2)
const rows = collectSamples(pages).map(({ id, code }) => {
	const started = performance.now()
	const run = spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
		cwd,
		encoding: 'utf8',
		timeout: 60_000,
		env: { ...process.env, NODE_NO_WARNINGS: '1' },
	})
	const error =
		run.status === 0 ? '' : (run.stderr.match(/^\w*(?:Error|Exception)[^\n]*/m)?.[0] ?? `exit ${run.status}`)
	return { id, ok: run.status === 0, ms: Math.round(performance.now() - started), error: error.slice(0, 160) }
})
console.log(
	JSON.stringify({ node: process.version, passed: rows.filter((r) => r.ok).length, total: rows.length, rows }, null, 1),
)
