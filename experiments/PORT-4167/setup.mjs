/** Bundles the checkout's own TEVM packages into this folder's node_modules. Repository sources are only read. Needs bun. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
for (const name of ['errors', 'utils', 'node', 'actions', 'memory-client']) {
	const from = `${here}../../packages/${name}`
	const to = `${here}node_modules/@tevm/${name}`
	const entry = existsSync(`${from}/src/index.js`) ? 'index.js' : 'index.ts'
	mkdirSync(`${to}/dist`, { recursive: true })
	copyFileSync(`${from}/package.json`, `${to}/package.json`)
	execFileSync(
		'bun',
		['build', `${from}/src/${entry}`, '--outdir', `${to}/dist`, '--packages', 'external', '--target', 'node'],
		{ stdio: 'inherit' },
	)
}
