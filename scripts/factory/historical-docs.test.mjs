import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { emitDocsMarkdown, mdxToCleanMarkdown } from './emit-docs-markdown.mjs'
import { extractDocDescription, extractDocTitle } from './generate-llms-txt.mjs'

// 31fc5ab89d21c3445a6ac20e3f4c6501dc40a575, 694f1536993d616d6fedffcb94ed370c41efc3b2,
// 5bf24f5bc68c6402386a208614f90308c758740e: generated combinations of the actual failure boundaries.
test('512 seeded pages retain code, quote scalars and resolve only known wiki links', () => {
	let seed = 0x31fc5ab8
	for (let i = 0; i < 512; i++) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const title = `TEVM's guide ${seed}`
		const description = `Use ZEVM's engine ${seed}.`
		const quote = (value) =>
			i % 3 === 0 ? value : i % 3 === 1 ? JSON.stringify(value) : `'${value.replaceAll("'", "''")}'`
		const nl = i % 2 ? '\r\n' : '\n'
		const code = [
			`import { value${seed} } from 'tevm'`,
			':::code-group',
			'<Tabs>',
			'[[known|code label]]',
			`const n = ${seed}`,
		]
		const raw = [
			'---',
			`title: ${quote(title)}`,
			`description: ${quote(description)}`,
			'---',
			"import { Tabs } from 'ui'",
			'[[known|live link]] [[missing|missing link]]',
			':::code-group',
			'<Tabs>',
			'```ts',
			...code,
			'```',
			'</Tabs>',
			':::',
		].join(nl)
		assert.equal(extractDocTitle(raw, 'fallback'), title)
		assert.equal(extractDocDescription(raw), description)
		const clean = mdxToCleanMarkdown(raw, 'fallback', {
			wikiIds: new Set(['known']),
		})
		assert.equal(
			clean,
			`# ${title}\n\n[live link](/wiki/known.md) \`missing link\`\n\`\`\`ts\n${code.join('\n')}\n\`\`\`\n`,
		)
	}
})

// 00854e84afaa151305ed7cb183756feb42e60e41: exercise production filesystem emission,
// not a second implementation of the path-selection algorithm.
test('emits byte-identical reachable docs into all four active static output layouts', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tevm-history-docs-'))
	const put = async (path, text) => {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), text)
	}
	try {
		await put('docs/node/src/content/docs/index.mdx', '---\ntitle: TEVM\n---\nWelcome\n')
		await put(
			'docs/node/src/content/docs/guides/native/index.mdx',
			"---\ntitle: ZEVM's guide\n---\n```ts\nimport { tevm } from 'tevm'\n```\n",
		)
		await put(
			'.smithers/coding-project.json',
			JSON.stringify({
				pages: [
					{
						id: 'start',
						title: 'Start',
						purpose: 'Read',
						document: '.smithers/wiki/start.md',
					},
				],
			}),
		)
		await put('.smithers/wiki/start.md', '# Start\n[[start|Self]] [[absent]]\n')
		await put('.smithers/history/MYTHICAL.md', '# History\nTimeline\n')
		const targets = [
			'docs/node/dist',
			'docs/node/dist/public',
			'docs/node/.vercel/output/static',
			'.vercel/output/static',
		]
		for (const target of targets) await mkdir(join(root, target), { recursive: true })
		const result = await emitDocsMarkdown({ root })
		assert.equal(result.count, 6)
		assert.deepEqual(
			result.targetDirs,
			targets.map((p) => join(root, p)),
		)
		const expectedRoutes = [
			'/guides/native.md',
			'/index.md',
			'/wiki/start.md',
			'/wiki/mythical-history.md',
			'/llms.txt',
			'/llms-full.txt',
		]
		assert.deepEqual(result.routes, expectedRoutes)
		const first = new Map()
		for (const route of expectedRoutes) {
			const expected = await readFile(join(result.targetDirs[0], route.slice(1)), 'utf8')
			first.set(route, expected)
			for (const dir of result.targetDirs) assert.equal(await readFile(join(dir, route.slice(1)), 'utf8'), expected)
		}
		const llms = first.get('/llms.txt')
		const links = [...llms.matchAll(/\]\(https:\/\/node\.tevm\.sh(\/[^)]+)\)/g)].map((m) => m[1])
		assert.deepEqual(links.sort(), expectedRoutes.filter((p) => p.endsWith('.md')).sort())
		assert.match(first.get('/guides/native.md'), /import \{ tevm \} from 'tevm'/)
		assert.equal(first.get('/wiki/start.md'), '# Start\n[Self](/wiki/start.md) `absent`\n')
		await emitDocsMarkdown({ root })
		for (const route of expectedRoutes)
			assert.equal(await readFile(join(result.targetDirs[0], route.slice(1)), 'utf8'), first.get(route))
		await rm(join(root, '.smithers/wiki/start.md'))
		await assert.rejects(emitDocsMarkdown({ root }), { code: 'ENOENT' })
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('large fenced documentation retains every executable import', {
	timeout: 10000,
}, () => {
	const line = "import { createMemoryClient } from 'tevm'\n"
	const raw = `# Large\n\n\`\`\`ts\n${line.repeat(20000)}\`\`\`\n`
	assert.equal(mdxToCleanMarkdown(raw, 'fallback'), raw)
})
