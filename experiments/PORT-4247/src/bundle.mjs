import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile } from '@mdx-js/mdx'
import { build } from 'esbuild'
import rehypeSlug from 'rehype-slug'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import { readFile } from 'node:fs/promises'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const entry = (directory, name) => {
	const found = ['.ts', '.js'].map((suffix) => join(directory, `${name}${suffix}`)).find(existsSync)
	if (!found) throw new Error(`No ${name}.ts or ${name}.js in ${directory}`)
	return found
}

/**
 * Resolve tevm to its source in the checkout, so the page runs the revision
 * being documented rather than a published release, and route the engine
 * through src/engine-host.js.
 */
const tevmSource = (repo) => ({
	name: 'tevm-source',
	setup({ onResolve }) {
		onResolve({ filter: /^tevm(\/[\w-]+)?$/ }, ({ path }) => ({
			path: entry(join(repo, path), 'index'),
			sideEffects: false,
		}))
		onResolve({ filter: /^@tevm\/[\w-]+$/ }, ({ path }) => {
			const directory = join(repo, 'packages', path.slice('@tevm/'.length), 'src')
			return existsSync(directory) ? { path: entry(directory, 'index'), sideEffects: false } : undefined
		})
		onResolve({ filter: /^@evmts\/zevm\/browser$/ }, () => ({ path: join(root, 'src/engine-host.js') }))
		onResolve({ filter: /^@evmts\/zevm-real\/browser$/ }, () => ({
			path: join(root, 'node_modules/@evmts/zevm/src/browser.js'),
		}))
	},
})

const shared = (repo) => ({
	bundle: true,
	format: 'esm',
	target: 'es2022',
	nodePaths: [join(root, 'node_modules')],
	plugins: [tevmSource(repo)],
	logLevel: 'error',
})

/** The runtime for Node with the browser's module graph: `process` is hidden so tevm selects WASM. */
export const bundleForNode = (repo, outfile) =>
	build({
		...shared(repo),
		platform: 'browser',
		entryPoints: [join(root, 'src/execute.js')],
		define: { 'globalThis.process': 'undefined' },
		outfile,
	})

export const bundleForBrowser = (repo, outdir) => {
	const options = { ...shared(repo), platform: 'browser', minify: true, outdir }
	return Promise.all([
		// One file: a worker on a slow link should not discover its imports one round trip at a time.
		build({ ...options, entryPoints: { worker: join(root, 'src/worker.js') } }),
		build({ ...options, entryPoints: { cells: join(root, 'src/cells.js') } }),
		build({ ...options, entryPoints: { vocs: join(root, 'src/vocs.js') }, external: ['./cells.js'] }),
	])
}

/** The bare engine, for the benchmark's main-thread control. Not loaded by any page. */
export const bundleBenchControl = (outdir) =>
	build({
		bundle: true,
		format: 'esm',
		minify: true,
		entryPoints: { backend: join(root, 'node_modules/@evmts/zevm/src/browser.js') },
		logLevel: 'error',
		outdir,
	})

const mdx = {
	name: 'mdx',
	setup({ onLoad }) {
		onLoad({ filter: /\.mdx$/ }, async ({ path }) => ({
			contents: String(
				await compile(await readFile(path, 'utf8'), {
					remarkPlugins: [remarkFrontmatter, remarkGfm],
					rehypePlugins: [rehypeSlug],
				}),
			),
			loader: 'js',
		}))
	},
}

/** The unmodified pages, sidebar config and React diagrams, as a build-time module. */
export const bundlePages = (repo, pages, outfile) =>
	build({
		bundle: true,
		format: 'esm',
		platform: 'node',
		jsx: 'automatic',
		nodePaths: [join(root, 'node_modules')],
		external: ['react', 'react-dom', 'react/jsx-runtime'],
		logLevel: 'error',
		outfile,
		stdin: {
			resolveDir: join(repo, 'sites/core'),
			contents: [
				`export { default as config } from './vocs.config.ts'`,
				...pages.map((page, index) => `import P${index} from './pages/${page}.mdx'`),
				`export const pages = { ${pages.map((page, index) => `${JSON.stringify(page)}: P${index}`).join(', ')} }`,
			].join('\n'),
		},
		plugins: [
			mdx,
			{
				name: 'site-modules',
				setup({ onResolve, onLoad }) {
					onResolve({ filter: /^vocs\/config$/ }, () => ({ path: 'vocs-config', namespace: 'stub' }))
					onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const defineConfig = (config) => config' }))
					onResolve({ filter: /^@tevm\/docs-shared/ }, ({ path }) => ({
						path: join(repo, 'sites/shared/src', path.endsWith('/site-links') ? 'SiteLinks.tsx' : 'config.ts'),
					}))
				},
			},
		],
	})
