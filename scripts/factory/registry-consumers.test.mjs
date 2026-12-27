import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { candidateRegistry } from './candidate-registry.mjs'
import { knownDiagnostics, verifyVersions, versions } from './consumer-versions.mjs'

function fixture(t) {
	const dir = mkdtempSync(join(tmpdir(), 'registry-test-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	return dir
}

function manifest(dir, name, version, dependencies) {
	mkdirSync(dir, { recursive: true })
	writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, dependencies }))
}

test('a nested incompatible sibling fails even if a matching copy is hoisted', (t) => {
	const root = fixture(t)
	const consumer = join(root, 'node_modules/tevm')
	const actions = join(consumer, 'node_modules/@tevm/actions')
	manifest(consumer, 'tevm', '2.0.0', { '@tevm/actions': '*', '@tevm/errors': '*' })
	manifest(actions, '@tevm/actions', '2.0.0', { '@tevm/errors': '*' })
	manifest(join(root, 'node_modules/@tevm/errors'), '@tevm/errors', '2.0.0')
	const expected = { tevm: '2.0.0', '@tevm/errors': '2.0.0' }
	verifyVersions(versions(root), expected)
	manifest(join(actions, 'node_modules/@tevm/errors'), '@tevm/errors', '1.0.0-next.148')
	assert.throws(() => verifyVersions(versions(root), expected), /@tevm\/errors.*1\.0\.0-next\.148/)
})

test('follows pnpm symlinks, detects missing engine and terminates on cycles', (t) => {
	const root = fixture(t)
	const pkg = join(root, 'store/node_modules/tevm')
	manifest(pkg, 'tevm', '2.0.0', { '@tevm/actions': '*' })
	manifest(join(root, 'store/node_modules/@tevm/actions'), '@tevm/actions', '2.0.0', { '@tevm/actions': '*' })
	mkdirSync(join(root, 'node_modules'))
	symlinkSync(pkg, join(root, 'node_modules/tevm'), 'dir')
	const actual = versions(root)
	verifyVersions(actual, { '@tevm/actions': '2.0.0' })
	assert.throws(() => verifyVersions(actual, { '@evmts/zevm': '0.2.0' }), /found nothing/)
})

test('candidate registry serves scoped packages and never supplies a local engine', async (t) => {
	const root = fixture(t)
	for (const name of ['tevm', '@tevm/actions', '@evmts/zevm']) {
		manifest(join(root, 'package'), name, '2.0.0', { '@tevm/actions': '^2.0.0' })
		execFileSync('tar', ['-czf', name.replace('/', '-') + '.tgz', 'package'], { cwd: root })
	}
	const registry = await candidateRegistry(root)
	t.after(registry.close)
	const response = await fetch(`${registry.url}/@tevm%2factions`)
	const pkg = await response.json()
	const { dist } = pkg.versions['2.0.0']
	assert.match(dist.integrity, /^sha512-/)
	assert.equal((await fetch(dist.tarball)).status, 200)
	assert.equal((await fetch(`${registry.url}/@evmts%2fzevm`)).status, 404)
	assert.equal((await fetch(`${registry.url}/@tevm%2fmissing`)).status, 404)
})

test('a known builtin must not hide a new browser diagnostic', () => {
	const row = { kind: 'voltaire', stage: 'bundle', resolved: { '@tevm/voltaire': ['0.7.0'] } }
	const known = ['Could not resolve "path"', 'Could not resolve "url"', 'Could not resolve "fs/promises"']
	assert.equal(knownDiagnostics({ ...row, diagnostics: known }), true)
	assert.equal(knownDiagnostics({ ...row, diagnostics: [...known, 'Could not resolve "new-package"'] }), false)
	assert.equal(knownDiagnostics({ ...row, diagnostics: [] }), false)
	assert.equal(knownDiagnostics({ ...row, stage: 'install', diagnostics: known }), false)
	assert.equal(knownDiagnostics({ ...row, resolved: { '@tevm/voltaire': ['0.8.0'] }, diagnostics: known }), false)
})

test('only recognized import errors on the affected tag are warnings', () => {
	const row = { kind: 'latest', stage: 'example', resolved: { tevm: ['1.0.0-next.149'] } }
	const syntax = "SyntaxError: The requested module 'viem/chains' does not provide an export named 'ekta'"
	assert.equal(knownDiagnostics({ ...row, diagnostics: [syntax] }), true)
	assert.equal(knownDiagnostics({ ...row, diagnostics: [syntax, 'TypeError: new failure'] }), false)
	assert.equal(knownDiagnostics({ ...row, kind: 'legacy', diagnostics: [syntax] }), false)
})
