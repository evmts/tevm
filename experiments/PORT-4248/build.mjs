// Bundle this checkout's tevm source for the browser, one entry per documented import specifier.
// usage: node build.mjs --repo <tevm checkout> --deps <dir with node_modules> --out <dir> [--node]
// --node builds the same source as an importable Node package: the native reference for the benchmark.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { brotliCompressSync, gzipSync } from 'node:zlib'

const { values } = parseArgs({
	options: { repo: { type: 'string' }, deps: { type: 'string' }, out: { type: 'string' }, node: { type: 'boolean' } },
})
const here = dirname(fileURLToPath(import.meta.url))
const [repo, deps, out] = [values.repo, values.deps, values.out].map((path) => resolve(path))
const require = createRequire(join(deps, 'package.json'))
const esbuild = require('esbuild')
const zevmBrowser = require.resolve('@evmts/zevm/browser')

const sources = {
	name: 'tevm-sources',
	setup(build) {
		build.onResolve({ filter: /^@tevm\/[\w-]+$/ }, ({ path }) => {
			const dir = join(repo, 'packages', path.slice(6), 'src')
			return { path: join(dir, readdirSync(dir).includes('index.js') ? 'index.js' : 'index.ts') }
		})
		build.onResolve({ filter: /^real:zevm-browser$/ }, () => ({ path: zevmBrowser }))
		if (!values.node)
			build.onResolve({ filter: /^@evmts\/zevm\/browser$/ }, () => ({ path: join(here, 'src/observed-zevm.mjs') }))
		// Everything else resolves from the declared dependency directory.
		build.onResolve({ filter: /^[^./]/ }, async (args) => {
			if (
				args.pluginData?.seen ||
				args.path.startsWith('node:') ||
				args.path.startsWith('real:') ||
				args.kind === 'entry-point'
			)
				return
			return build.resolve(args.path, {
				kind: args.kind,
				resolveDir: args.resolveDir.startsWith(deps) ? args.resolveDir : deps,
				pluginData: { seen: true },
			})
		})
	},
}

const facade = (name) => join(repo, 'tevm', name, 'index.js')
const entries = {
	tevm: facade('.'),
	'tevm/actions': facade('actions'),
	'tevm/common': facade('common'),
	'tevm/contract': facade('contract'),
	'tevm/memory-client': facade('memory-client'),
	'tevm/node': facade('node'),
	'tevm/utils': facade('utils'),
}
const local = values.node
	? {}
	: {
			'node:assert/strict': join(here, 'src/assert.mjs'),
			worker: join(here, 'src/worker.mjs'),
			'live-samples': join(here, 'src/live-samples.mjs'),
			runner: join(here, 'src/runner.mjs'),
		}
const file = (specifier) => specifier.replace(/[:/]/g, '-')
mkdirSync(out, { recursive: true })
const result = await esbuild.build({
	entryPoints: Object.entries({ ...entries, ...local }).map(([specifier, path]) => ({
		in: path,
		out: file(specifier),
	})),
	outdir: out,
	bundle: true,
	splitting: true,
	format: 'esm',
	platform: values.node ? 'node' : 'browser',
	target: 'es2022',
	minify: !values.node,
	metafile: true,
	// The checkout's tsconfig files extend a workspace package that need not be installed here.
	tsconfigRaw: '{}',
	plugins: [sources],
	logLevel: 'warning',
	...(values.node ? { external: ['@evmts/zevm', 'bufferutil', 'utf-8-validate'] } : {}),
})
if (!values.node) {
	const wasm = require.resolve('@evmts/zevm/zevm.wasm')
	cpSync(wasm, join(out, basename(wasm)))
	cpSync(join(here, 'src/live-samples.css'), join(out, 'live-samples.css'))
	const modules = Object.fromEntries(
		[...Object.keys(entries), 'node:assert/strict'].map((name) => [name, `${file(name)}.js`]),
	)
	writeFileSync(join(out, 'manifest.json'), JSON.stringify({ worker: 'worker.js', wasm: basename(wasm), modules }))
}
if (values.node) {
	const exports = Object.fromEntries(
		Object.keys(entries).map((name) => [name.replace('tevm', '.'), `./${file(name)}.js`]),
	)
	writeFileSync(join(out, 'package.json'), JSON.stringify({ name: 'tevm', type: 'module', exports }))
}
const sizes = readdirSync(out)
	.filter((name) => /\.(js|css|wasm|json)$/.test(name))
	.map((name) => {
		const bytes = readFileSync(join(out, name))
		return { name, raw: bytes.length, gzip: gzipSync(bytes).length, br: brotliCompressSync(bytes).length }
	})
console.log(JSON.stringify({ warnings: result.warnings.length, sizes }, null, 1))
