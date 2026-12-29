import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

test('a failed native checkout can be retried without replacing an existing sibling', async (t) => {
	const parent = mkdtempSync(join(tmpdir(), 'tevm-native-'))
	t.after(() => rmSync(parent, { force: true, recursive: true }))
	const root = join(parent, 'tevm')
	const script = join(root, 'scripts/factory/checkout-native.mjs')
	mkdirSync(join(root, 'scripts/factory'), { recursive: true })
	mkdirSync(join(root, 'factory'))
	copyFileSync(new URL('./checkout-native.mjs', import.meta.url), script)
	const revision = 'a'.repeat(40)
	const pins = { voltaire: revision, 'guillotine-mini': revision, guillotine: revision, zevm: revision }
	writeFileSync(join(root, 'factory/native-dependencies.json'), JSON.stringify(pins))

	let fail = 'fetch'
	let head = revision
	let fetches = 0
	const git = t.mock.method(childProcess, 'execFileSync', (command, args) => {
		assert.equal(command, 'git')
		if (args[0] === 'fetch') fetches++
		if (args[0] === fail) throw new Error('interrupted')
		return args[0] === 'rev-parse' ? head : ''
	})
	syncBuiltinESMExports()
	t.after(() => {
		git.mock.restore()
		syncBuiltinESMExports()
	})
	const run = (attempt) => import(`${pathToFileURL(script).href}?${attempt}`)
	await assert.rejects(run(1), /interrupted/)
	assert.deepEqual(readdirSync(parent), ['tevm'])
	fail = 'submodule'
	await assert.rejects(run(2), /interrupted/)
	assert.deepEqual(readdirSync(parent), ['tevm'])
	fail = ''
	await run(3)
	assert.equal(fetches, 6)
	const marker = join(parent, 'voltaire', 'local-work')
	writeFileSync(marker, 'keep')
	head = 'b'.repeat(40)
	await assert.rejects(run(4), /checkout preserved/)
	assert.equal(existsSync(marker), true)
	assert.equal(fetches, 6)
})
