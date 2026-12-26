import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('samples require the workspace link even when another tevm has the same version', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-core-samples-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const site = join(root, 'sites/core')
	const runner = join(site, 'scripts/verify-samples.mjs')
	const workspace = join(root, 'tevm')
	const installed = join(site, 'node_modules/tevm')
	for (const dir of [workspace, installed, join(site, 'scripts'), join(site, 'pages')])
		mkdirSync(dir, { recursive: true })
	copyFileSync(new URL('./verify-samples.mjs', import.meta.url), runner)
	const manifest = JSON.stringify({ name: 'tevm', version: '2.0.0' })
	for (const dir of [workspace, installed]) writeFileSync(join(dir, 'package.json'), manifest)
	const sample = "```ts\nimport 'tevm/package.json' with { type: 'json' }\n```\n"
	writeFileSync(join(site, 'pages/index.mdx'), sample.repeat(10))
	const run = () => spawnSync(process.execPath, [runner], { cwd: site, encoding: 'utf8' })

	const copy = run()
	assert.equal(copy.status, 1)
	assert.match(copy.stderr, /Expected the workspace tevm package/)

	rmSync(installed, { recursive: true })
	symlinkSync(workspace, installed, 'junction')
	const linked = run()
	assert.equal(linked.status, 0, linked.stderr)
	assert.match(linked.stdout, /Executed 10 samples against tevm@2\.0\.0/)
})
