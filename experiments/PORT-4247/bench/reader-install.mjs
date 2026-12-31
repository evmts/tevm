// Runs every documented sample the way a reader does after `pnpm add tevm viem`.
// usage: node bench/reader-install.mjs <sites/core/pages> <project dir with node_modules>
import { spawnSync } from 'node:child_process'
import { extractSamples } from '../src/samples.mjs'

const [pages, cwd] = process.argv.slice(2)
let passed = 0
const samples = extractSamples(pages)
for (const { id, code } of samples) {
	const run = spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
		cwd,
		encoding: 'utf8',
		timeout: 20_000,
	})
	if (run.status === 0) passed += 1
	const reason = run.error?.code ?? (run.stderr || '').split('\n').find((line) => /Error/.test(line)) ?? ''
	console.log(run.status === 0 ? 'PASS' : 'FAIL', id, run.status === 0 ? '' : reason.slice(0, 160))
}
console.log(`${passed}/${samples.length} samples pass on Node ${process.version}`)
