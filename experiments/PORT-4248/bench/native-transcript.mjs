// Run samples in Node on the native ZEVM addon with the browser runner's own assert module, and
// print what each check observed. This is the reference the browser transcript must equal.
// usage: node bench/native-transcript.mjs <samples.json> <dirWithNodeModules>
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { onCheck, show } from '../src/assert.mjs'
import { linkImports } from '../src/imports.mjs'

const [file, deps] = process.argv.slice(2)
const require = createRequire(resolve(deps, 'package.json'))
const print = console.log
const transcript = {}
for (const { id, code } of JSON.parse(readFileSync(file, 'utf8'))) {
	const seen = { ok: true, checks: [], logs: [] }
	onCheck(({ actual }) => seen.checks.push(actual))
	console.log = (...values) => seen.logs.push(values.map((v) => (typeof v === 'string' ? v : show(v))).join(' '))
	const linked = linkImports(code, (specifier) =>
		specifier === 'node:assert/strict'
			? new URL('../src/assert.mjs', import.meta.url).href
			: pathToFileURL(require.resolve(specifier)).href,
	)
	const started = performance.now()
	try {
		await import(`data:text/javascript,${encodeURIComponent(linked)}`)
	} catch (error) {
		Object.assign(seen, { ok: false, error: error.message })
	}
	transcript[id] = { ...seen, ms: performance.now() - started }
}
print(JSON.stringify(transcript))
process.exit()
