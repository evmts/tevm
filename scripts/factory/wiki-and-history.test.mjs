import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { syncMythicalHistory } from './mythical-history.mjs'
import { verifyWiki } from './verify-wiki.mjs'

test('Obsidian wiki catalog, inputs, and all [[wikilinks]] resolve cleanly', async () => {
	const res = await verifyWiki()
	assert.equal(res.ok, true)
	assert.ok(res.pages >= 8)
	assert.ok(res.wikilinks >= 10)
})

test('verifyWiki rejects path traversal and .env.* secret inputs', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'tevm-wiki-sec-'))
	try {
		await mkdir(join(dir, '.smithers/wiki'), { recursive: true })
		const makePages = (input) =>
			Array.from({ length: 5 }, (_, i) => ({
				id: `p${i}`,
				document: `.smithers/wiki/p${i}.md`,
				inputs: [i === 0 ? input : `.smithers/wiki/p${i}.md`],
			}))
		for (let i = 0; i < 5; i += 1) {
			await writeFile(join(dir, `.smithers/wiki/p${i}.md`), `# Page ${i}\n`)
		}
		await writeFile(join(dir, '.env.local'), 'SECRET=1\n')
		await writeFile(
			join(dir, '.smithers/coding-project.json'),
			JSON.stringify({ wiki: true, pages: makePages('.env.local') }),
		)
		await assert.rejects(() => verifyWiki(dir), /forbidden wiki input path/)

		await writeFile(
			join(dir, '.smithers/coding-project.json'),
			JSON.stringify({ wiki: true, pages: makePages('/etc/hosts') }),
		)
		await assert.rejects(() => verifyWiki(dir), /repo-relative path/)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
})

test('Mythical history epics, paths, and MYTHICAL.md projection stay synchronized', async () => {
	const res = await syncMythicalHistory({ write: false })
	assert.equal(res.ok, true)
	assert.ok(res.epics >= 6)
	assert.ok(res.chapters >= 8)
})
