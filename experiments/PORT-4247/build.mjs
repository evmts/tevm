/**
 * Builds the unmodified sites/core pages into static, executable documents.
 * Every sample runs here on the same WASM engine the page uses; one failing
 * sample fails the build. Its checks are written into the HTML.
 * usage: TEVM_REPO=/path/to/tevm node build.mjs [outdir]
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createElement as h, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createHighlighter } from 'shiki'
import { bundleBenchControl, bundleForBrowser, bundleForNode, bundlePages } from './src/bundle.mjs'
import { collectPages, extractSamples } from './src/samples.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const repo = resolve(process.env.TEVM_REPO ?? join(root, '../..'))
const out = resolve(process.argv[2] ?? join(root, 'dist'))
const work = join(root, '.build')
const pagesDir = join(repo, 'sites/core/pages')
mkdirSync(join(out, 'live'), { recursive: true })
mkdirSync(work, { recursive: true })

const samples = extractSamples(pagesDir)
const pageNames = [...new Set(collectPages(pagesDir).map((file) => file.slice(pagesDir.length + 1, -'.mdx'.length)))]
await Promise.all([
	bundleForNode(repo, join(work, 'execute.mjs')),
	bundleForBrowser(repo, join(out, 'live')),
	bundleBenchControl(join(out, 'bench')),
	bundlePages(repo, pageNames, join(work, 'pages.mjs')),
])
const wasmFile = join(root, 'node_modules/@evmts/zevm/src/zevm.wasm')
cpSync(wasmFile, join(out, 'live/zevm.wasm'))
cpSync(join(root, 'src/style.css'), join(out, 'live/style.css'))

const fresh = (name) => import(`${pathToFileURL(join(work, name))}?${Date.now()}`)
const { execute } = await fresh('execute.mjs')
const module = await WebAssembly.compile(readFileSync(wasmFile))
const evidence = new Map()
for (const { id, code } of samples) {
	let network = false
	const run = await execute(code, {
		module,
		fetch: async () => {
			network = true
			throw new Error('The build does not use the network')
		},
	})
	if (!run.ok && !network) {
		console.error(`Sample ${id} failed: ${run.error.line ? `line ${run.error.line}: ` : ''}${run.error.message}`)
		process.exitCode = 1
	}
	evidence.set(code, { id, network, run })
}
if (process.exitCode) process.exit()

const shiki = await createHighlighter({ themes: ['github-light', 'github-dark'], langs: ['ts', 'bash'] })
const highlight = (code, lang) =>
	shiki.codeToHtml(code.replace(/\n$/, ''), { lang, themes: { light: 'github-light', dark: 'github-dark' }, defaultColor: false })

const Evidence = ({ run, network }) =>
	network
		? h('p', { className: 'cell-recorded' }, 'Reads a live network, so it was not run when this page was built.')
		: h(
				Fragment,
				null,
				h('p', { className: 'cell-recorded' }, `Ran when this page was built: ${run.checks.length} checks passed.`),
				h(
					'ol',
					{ className: 'cell-checks' },
					run.checks.map(({ line, operator, actual, expected }, index) =>
						h(
							'li',
							{ key: index, className: 'pass' },
							h('span', { className: 'mark' }, 'Pass'),
							h('span', { className: 'line' }, `line ${line}`),
							h('code', null, operator === 'ok' ? actual : `${actual} = ${expected}`),
						),
					),
				),
			)

const Pre = ({ children }) => {
	const code = children.props.children
	const language = /language-(\w+)/.exec(children.props.className ?? '')?.[1]
	if (typeof code !== 'string') return h('pre', null, children)
	const record = evidence.get(code)
	const html = { __html: language ? highlight(code, language) : `<pre>${renderToStaticMarkup(code)}</pre>` }
	if (!record) return h('div', { dangerouslySetInnerHTML: html })
	return h(
		'div',
		{ 'data-tevm-cell': record.id, className: 'cell' },
		h('div', { className: 'cell-code', dangerouslySetInnerHTML: html }),
		h('div', { className: 'cell-results' }, h(Evidence, record)),
	)
}
const Table = (props) => h('div', { className: 'scroll' }, h('table', props))

const { pages, config } = await fresh('pages.mjs')
const siteCss = ['sites/shared/src/styles.css', 'sites/core/styles.css']
	.map((file) => readFileSync(join(repo, file), 'utf8').replace(/^@import.*$/gm, ''))
	.join('\n')
	// Vocs toggles a class; a page without JavaScript follows the system setting.
	.replace(/:root\.dark([^{]*)\{([^}]*)\}/g, '@media (prefers-color-scheme: dark) { :root$1{$2} }')
writeFileSync(join(out, 'live/site.css'), siteCss)

for (const name of pageNames) {
	const source = readFileSync(join(pagesDir, `${name}.mdx`), 'utf8')
	const meta = (key) => new RegExp(`^${key}: (.*)$`, 'm').exec(source)?.[1] ?? ''
	const route = name === 'index' ? '/' : `/${name}`
	const nav = config.sidebar.map(({ text, items }) =>
		h(
			'section',
			{ key: text },
			h('h2', null, text),
			items.map(({ text: label, link }) =>
				h('a', { key: link, href: link, 'aria-current': link === route ? 'page' : undefined }, label),
			),
		),
	)
	const body = renderToStaticMarkup(
		h(
			Fragment,
			null,
			h('a', { className: 'skip', href: '#content' }, 'Skip to content'),
			h('nav', { className: 'side', 'aria-label': 'Documentation' }, h('a', { href: '/', className: 'brand' }, config.title), nav),
			h('div', { id: 'content', className: 'content', role: meta('layout') === 'landing' ? undefined : 'main' },
				h(pages[name], { components: { pre: Pre, table: Table } })),
		),
	)
	const file = join(out, name === 'index' ? 'index.html' : `${name}/index.html`)
	mkdirSync(dirname(file), { recursive: true })
	writeFileSync(
		file,
		`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${meta('title')} · ${config.title}</title><meta name="description" content="${meta('description').replaceAll('"', '&quot;')}"><link rel="stylesheet" href="/live/site.css"><link rel="stylesheet" href="/live/style.css"><script type="module" src="/live/cells.js"></script></head><body>${body}</body></html>`,
	)
}
const ran = [...evidence.values()].filter(({ network }) => !network)
console.log(
	`${pageNames.length} pages, ${ran.length} of ${samples.length} samples run on WASM (${samples.length - ran.length} need a network), ${ran.reduce((sum, { run }) => sum + run.checks.length, 0)} checks passed`,
)
process.exit()
