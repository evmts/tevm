import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { emitDocsMarkdown, mdxToCleanMarkdown } from './emit-docs-markdown.mjs'
import { DOCS_ORIGIN, extractDocDescription, extractDocTitle } from './generate-llms-txt.mjs'

test('extractDocTitle and extractDocDescription preserve apostrophes and quoted YAML values', () => {
	const unquoted = [
		'---',
		'title: Browsers & WebAssembly',
		"description: Run TEVM using ZEVM's WebAssembly reactor or Guillotine Mini's tracer.",
		'---',
		'',
		'# Ignored H1',
	].join('\n')
	assert.equal(extractDocTitle(unquoted, 'Fallback'), 'Browsers & WebAssembly')
	assert.equal(
		extractDocDescription(unquoted),
		"Run TEVM using ZEVM's WebAssembly reactor or Guillotine Mini's tracer.",
	)

	const doubleQuoted = [
		'---',
		'title: "TEVM\'s JSON-RPC"',
		'description: "Connect to TEVM\'s \\"ZEVM\\" dispatcher."',
		'---',
	].join('\n')
	assert.equal(extractDocTitle(doubleQuoted, 'Fallback'), "TEVM's JSON-RPC")
	assert.equal(extractDocDescription(doubleQuoted), 'Connect to TEVM\'s "ZEVM" dispatcher.')

	const singleQuoted = ['---', "title: 'TEVM''s CLI'", "description: 'Run ''tevm serve'' locally.'", '---'].join('\n')
	assert.equal(extractDocTitle(singleQuoted, 'Fallback'), "TEVM's CLI")
	assert.equal(extractDocDescription(singleQuoted), "Run 'tevm serve' locally.")
})

test('mdxToCleanMarkdown strips top-level MDX imports, Starlight tags, and directives while preserving fenced imports and linkifying wikilinks', () => {
	const raw = [
		'---',
		'title: Quickstart',
		'description: Run TEVM',
		'---',
		"import { Steps, Tabs, TabItem } from '@astrojs/starlight/components'",
		'',
		'See [[architecture]] and [[mcp-and-byoa|MCP guide]].',
		'',
		':::tip[Automining]',
		'Automining is enabled by default.',
		':::',
		'',
		'<Tabs>',
		'<TabItem label="pnpm">',
		'```ts',
		"import { createMemoryClient } from 'tevm'",
		'const client = createMemoryClient()',
		'```',
		'</TabItem>',
		'</Tabs>',
		'',
	].join('\n')
	const cleaned = mdxToCleanMarkdown(raw, 'Fallback', { wikiIds: new Set(['architecture', 'mcp-and-byoa']) })
	assert.equal(cleaned.startsWith('# Quickstart\n\nSee [architecture](/wiki/architecture.md)'), true)
	assert.equal(cleaned.includes('[MCP guide](/wiki/mcp-and-byoa.md)'), true)
	assert.equal(cleaned.includes('import { Steps'), false)
	assert.equal(cleaned.includes(':::'), false)
	assert.equal(cleaned.includes('<Tabs>'), false)
	assert.equal(cleaned.includes("import { createMemoryClient } from 'tevm'"), true)
	assert.equal(cleaned.includes('---'), false)
})

test('emitDocsMarkdown writes every llms.txt route as a real .md file plus llms-full.txt', async () => {
	const outDir = await mkdtemp(join(tmpdir(), 'tevm-docs-md-'))
	try {
		const result = await emitDocsMarkdown({ distDir: outDir })
		assert.ok(result.count >= 25, `expected >=25 emitted markdown files, got ${result.count}`)
		const llms = await readFile(join(outDir, 'llms.txt'), 'utf8')
		const links = [...llms.matchAll(/\]\((https:\/\/node\.tevm\.sh\/[^)]+)\)/g)].map((m) => m[1])
		assert.ok(links.length >= 25, 'llms.txt should contain >=25 same-origin .md links')
		for (const url of links) {
			const rel = url.slice(`${DOCS_ORIGIN}/`.length)
			assert.ok(rel.endsWith('.md'), `expected .md route, got ${url}`)
			assert.equal(existsSync(join(outDir, rel)), true, `missing emitted markdown file for ${url}`)
		}
		assert.equal(existsSync(join(outDir, 'llms-full.txt')), true)
		assert.equal(existsSync(join(outDir, 'wiki/start-here.md')), true)
		assert.equal(existsSync(join(outDir, 'wiki/mythical-history.md')), true)
	} finally {
		await rm(outDir, { recursive: true, force: true })
	}
})

test('emitDocsMarkdown also populates dist/public and .vercel/output/static when present', async () => {
	const workDir = await mkdtemp(join(tmpdir(), 'tevm-docs-v2-'))
	const outDir = join(workDir, 'dist')
	const publicDir = join(outDir, 'public')
	const vercelStaticDir = join(workDir, '.vercel/output/static')
	await mkdir(publicDir, { recursive: true })
	await mkdir(vercelStaticDir, { recursive: true })
	try {
		const result = await emitDocsMarkdown({ distDir: outDir })
		assert.equal(result.targetDirs.length, 3)
		for (const dir of [outDir, publicDir, vercelStaticDir]) {
			assert.equal(existsSync(join(dir, 'llms.txt')), true)
			assert.equal(existsSync(join(dir, 'llms-full.txt')), true)
			assert.equal(existsSync(join(dir, 'start/quickstart.md')), true)
			assert.equal(existsSync(join(dir, 'wiki/start-here.md')), true)
			assert.equal(existsSync(join(dir, 'wiki/mythical-history.md')), true)
		}
		const llms = await readFile(join(vercelStaticDir, 'llms.txt'), 'utf8')
		assert.match(llms, /Public Coding Factory/)
	} finally {
		await rm(workDir, { recursive: true, force: true })
	}
})
