import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))

/** Bundle the repository's own, unmodified package sources, so the baseline is the code users run. */
export const loadOriginal = async () => {
	const repo = process.env.TEVM_REPO ?? join(here, '../../..')
	const entry = (name) => ['index.ts', 'index.js'].map((f) => join(repo, 'packages', name, 'src', f)).find(existsSync)
	const outfile = join(here, '../.original.mjs')
	await build({
		stdin: {
			contents: `export { definePredeploy } from '@tevm/predeploys'
export { createContract } from '@tevm/contract'
export { createMemoryClient } from '@tevm/memory-client'`,
			resolveDir: here,
		},
		bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
		external: ['@evmts/zevm', '@evmts/zevm/*'],
		nodePaths: [join(here, '../node_modules')],
		plugins: [{ name: 'tevm-src', setup: (b) => b.onResolve({ filter: /^@tevm\// }, ({ path }) => ({ path: entry(path.slice(6)) })) }],
	})
	return import(outfile)
}
