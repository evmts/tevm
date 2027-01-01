import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { knownDiagnostics, verifyVersions, versions } from '../../factory/consumer-versions.mjs'

function fixture(fn) {
	const root = mkdtempSync(join(tmpdir(), 'release-consumer-'))
	const put = (dir, name, version, extra = {}) => {
		const path = join(dir, 'node_modules', name)
		mkdirSync(path, { recursive: true })
		writeFileSync(join(path, 'package.json'), JSON.stringify({ name, version, ...extra }))
		return path
	}
	try {
		fn(root, put)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}
test('8026a385bc8cc0e45f1141f9f21e133cb36f6e97: importer-relative resolution catches nested conflicting peers', () =>
	fixture((root, put) => {
		const tevm = put(root, 'tevm', '1.0.0-next.149', {
			dependencies: { '@tevm/actions': '1.0.0-next.149' },
			peerDependencies: { viem: '2.37.13' },
		})
		const actions = put(tevm, '@tevm/actions', '1.0.0-next.149', { dependencies: { viem: '2.40.0' } })
		put(root, 'viem', '2.37.13')
		put(actions, 'viem', '2.40.0')
		const found = versions(root)
		assert.deepEqual(found.viem, ['2.40.0', '2.37.13'])
		assert.throws(() => verifyVersions(found, { viem: '2.37.13' }), /found 2.40.0, 2.37.13/)
		assert.doesNotThrow(() => verifyVersions(found, { tevm: '1.0.0-next.149', '@tevm/actions': '1.0.0-next.149' }))
	}))
test('symlinked package cycles terminate, identical versions deduplicate and missing versions fail', () =>
	fixture((root, put) => {
		const tevm = put(root, 'tevm', '1.0.0', { dependencies: { '@tevm/a': '1.0.0', '@tevm/b': '1.0.0' } })
		const a = put(root, '@tevm/a', '1.0.0', {
			optionalDependencies: { '@tevm/b': '1.0.0' },
			peerDependencies: { tevm: '1.0.0' },
		})
		const _b = put(root, '@tevm/b', '1.0.0', { dependencies: { '@tevm/a': '1.0.0' } })
		mkdirSync(join(a, 'node_modules'), { recursive: true })
		symlinkSync(tevm, join(a, 'node_modules/tevm'), 'dir')
		const found = versions(root)
		assert.deepEqual(found, { tevm: ['1.0.0'], '@tevm/a': ['1.0.0'], '@tevm/b': ['1.0.0'] })
		assert.throws(() => verifyVersions(found, { viem: '2.0.0' }), /found nothing/)
	}))
test('known diagnostics require exact release, stage, kind and every diagnostic; unrelated errors never excused', () => {
	const expected = [
		"SyntaxError: The requested module '@ethereumjs/evm' does not provide an export named 'EOFContainer'",
		"SyntaxError: The requested module 'viem/chains' does not provide an export named 'ekta'",
	]
	const base = { kind: 'latest', stage: 'example', resolved: { tevm: ['1.0.0-next.149'] }, diagnostics: expected }
	assert.equal(knownDiagnostics(base), true)
	for (const change of [
		{ kind: 'legacy' },
		{ stage: 'bundle' },
		{ resolved: { tevm: ['1.0.0-next.150'] } },
		{ diagnostics: [] },
		{ diagnostics: [...expected, 'unexpected fixture failure'] },
	])
		assert.equal(knownDiagnostics({ ...base, ...change }), false)
	const voltaire = {
		kind: 'voltaire',
		stage: 'bundle',
		resolved: { '@tevm/voltaire': ['0.7.0'] },
		diagnostics: ['Could not resolve "path"', 'Could not resolve "url"', 'Could not resolve "fs/promises"'],
	}
	assert.equal(knownDiagnostics(voltaire), true)
	assert.equal(knownDiagnostics({ ...voltaire, diagnostics: ['Could not resolve "child_process"'] }), false)
})
