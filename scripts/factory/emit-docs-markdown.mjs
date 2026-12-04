#!/usr/bin/env node
/**
 * Emits clean Markdown (.md) mirrors of every docs/node/src/content/docs page,
 * every .smithers/wiki page, and .smithers/history/MYTHICAL.md into docs/node/dist/
 * alongside llms.txt and llms-full.txt.
 *
 * Ensures every link in https://node.tevm.sh/llms.txt resolves to HTTP 200
 * Markdown so Smithers Cloud's in-app Docs tab and `/docs evmts/tevm` search
 * render every TEVM page natively.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
	DOCS_CONTENT_SUBPATH,
	extractDocTitle,
	listDocFiles,
	pageMarkdownRoute,
	renderLlmsTxt,
} from './generate-llms-txt.mjs'
import { readJson, repositoryRoot } from './lib.mjs'

const STARLIGHT_OPEN_TAG = /^\s*<\/?(?:Steps|Tabs|TabItem|Card|CardGrid|LinkCard|Aside|FileTree|Badge|div)\b[^>]*>\s*$/
const STARLIGHT_SELF_CLOSING = /^\s*<(?:ArchitectureDiagram)\b[^>]*\/>\s*$/
const DIRECTIVE_LINE = /^\s*:::(?:note|tip|caution|danger|code-group)?(?:\[([^\]]+)\])?\s*$/

/**
 * Strips YAML frontmatter, Starlight/Vocs directives, and top-level MDX-only import
 * statements or JSX wrapper tags (never inside fenced code blocks) while keeping
 * clean Markdown with a guaranteed top-level heading. Optionally converts Obsidian
 * `[[slug]]` wikilinks to clickable `/wiki/<slug>.md` links for web Markdown readers.
 * @param {string} raw
 * @param {string} fallbackTitle
 * @param {{ wikiIds?: Set<string> }} [options]
 */
export function mdxToCleanMarkdown(raw, fallbackTitle, { wikiIds } = {}) {
	const title = extractDocTitle(raw, fallbackTitle)
	let body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
	let inFence = false
	const kept = []
	for (const line of body.split(/\r?\n/)) {
		if (/^\s*```/.test(line)) {
			inFence = !inFence
			kept.push(line)
			continue
		}
		if (!inFence) {
			if (/^import\s+/.test(line)) continue
			const dirMatch = DIRECTIVE_LINE.exec(line)
			if (dirMatch) {
				if (dirMatch[1]) kept.push(`**${dirMatch[1]}**`)
				continue
			}
			if (STARLIGHT_OPEN_TAG.test(line) || STARLIGHT_SELF_CLOSING.test(line)) {
				const labelMatch = /label="([^"]+)"/.exec(line)
				const titleMatch = /title="([^"]+)"/.exec(line)
				const heading = labelMatch?.[1] ?? titleMatch?.[1]
				if (heading) kept.push(`### ${heading}`)
				continue
			}
		}
		let next = line
		if (!inFence && wikiIds) {
			next = next.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match, rawTarget, label) => {
				const target = String(rawTarget).trim()
				const text = (label ? String(label) : target).trim()
				if (wikiIds.has(target)) {
					return `[${text}](/wiki/${target}.md)`
				}
				return `\`${text}\``
			})
		}
		kept.push(next)
	}
	body = kept
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trimStart()
	if (!/^#\s+/m.test(body)) {
		body = `# ${title}\n\n${body}`
	}
	return `${body.trimEnd()}\n`
}

/**
 * Writes clean .md mirrors, llms.txt, and llms-full.txt into `distDir` and any active
 * static output directories created by Astro or Vercel Build Output API v3.
 * @param {{ root?: string, distDir?: string }} [options]
 */
export async function emitDocsMarkdown({ root = repositoryRoot, distDir = resolve(root, 'docs/node/dist') } = {}) {
	const docsDir = resolve(root, DOCS_CONTENT_SUBPATH)
	const files = await listDocFiles(docsDir)
	const candidates = [
		distDir,
		resolve(distDir, 'public'),
		resolve(dirname(distDir), '.vercel/output/static'),
		resolve(root, '.vercel/output/static'),
	]
	const targetDirs = [...new Set(candidates.filter((dir, index) => index === 0 || existsSync(dir)))]
	const written = []
	const fullCorpusParts = []

	/** @param {string} route @param {string} content */
	async function writeToTargets(route, content) {
		const rel = route.replace(/^\//, '')
		for (const dir of targetDirs) {
			const target = resolve(dir, rel)
			await mkdir(dirname(target), { recursive: true })
			await writeFile(target, content)
		}
		written.push(route)
	}

	for (const file of files) {
		const route = pageMarkdownRoute(docsDir, file)
		const raw = await readFile(file, 'utf8')
		const fallback = route === '/index.md' ? 'TEVM' : (route.replace(/\.md$/, '').split('/').at(-1) ?? 'Guide')
		const cleaned = mdxToCleanMarkdown(raw, fallback)
		await writeToTargets(route, cleaned)
		fullCorpusParts.push(`<!-- source: ${route} -->\n\n${cleaned}`)
	}

	// Mirror Obsidian Engineering Wiki pages and Mythical History into /wiki/*.md
	const wikiCatalog = await readJson(resolve(root, '.smithers/coding-project.json'))
	const wikiIds = new Set((wikiCatalog.pages ?? []).map((page) => page.id))
	for (const page of wikiCatalog.pages ?? []) {
		const src = resolve(root, page.document)
		const route = `/wiki/${page.id}.md`
		const raw = await readFile(src, 'utf8')
		await writeToTargets(route, mdxToCleanMarkdown(raw, page.title, { wikiIds }))
	}

	const mythicalSrc = resolve(root, '.smithers/history/MYTHICAL.md')
	await writeToTargets('/wiki/mythical-history.md', await readFile(mythicalSrc, 'utf8'))

	const llms = await renderLlmsTxt(root)
	await writeToTargets('/llms.txt', llms)
	await writeToTargets('/llms-full.txt', `${fullCorpusParts.join('\n---\n\n').trimEnd()}\n`)

	return { count: written.length, routes: written, targetDirs }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const result = await emitDocsMarkdown()
	console.log(`emitted ${result.count} markdown docs, llms.txt, and llms-full.txt into ${result.targetDirs.join(', ')}`)
}
