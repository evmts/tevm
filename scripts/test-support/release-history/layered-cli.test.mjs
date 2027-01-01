import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { runChild } from './child.mjs'

const script = resolve(import.meta.dirname, '../../publish-changeset-layers.mjs'),
	loader = join(import.meta.dirname, 'no-typescript.mjs')
function fixture(
	fn,
	graph = {
		base: {},
		peer: { peerDependencies: { base: '1.0.0' } },
		optional: { optionalDependencies: { peer: '1.0.0' } },
		consumer: { dependencies: { optional: '1.0.0' }, devDependencies: { consumer: '1.0.0' } },
	},
) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-layered-')))
	try {
		mkdirSync(join(root, '.changeset'))
		mkdirSync(join(root, 'bin'))
		mkdirSync(join(root, 'home'))
		writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n")
		const files = {},
			paths = []
		for (const [name, deps] of Object.entries(graph)) {
			const dir = join(root, 'packages', name)
			mkdirSync(dir, { recursive: true })
			const path = join(dir, 'package.json'),
				bytes = `${JSON.stringify({ name, version: '1.0.0', ...deps })}\n`
			writeFileSync(path, bytes)
			files[path] = bytes
			paths.push(path)
		}
		const backup = join(root, '.changeset/.publish-prep-backup.json')
		writeFileSync(backup, JSON.stringify({ version: 1, files }))
		writeFileSync(join(root, 'paths.json'), JSON.stringify(paths))
		const changeset = join(root, 'bin/changeset')
		writeFileSync(
			changeset,
			`#!${process.execPath}\nconst fs=require('node:fs');const paths=JSON.parse(fs.readFileSync('paths.json'));const active=paths.map(p=>JSON.parse(fs.readFileSync(p))).filter(p=>!p.private).map(p=>p.name);fs.appendFileSync('calls.jsonl',JSON.stringify({args:process.argv.slice(2),active})+'\\n');if(process.env.FAIL_ACTIVE&&active.includes(process.env.FAIL_ACTIVE))process.exit(23);`,
		)
		chmodSync(changeset, 0o700)
		const run = (extra = {}) =>
			runChild(process.execPath, ['--import', loader, script, '--tag', 'fixture'], {
				cwd: root,
				env: {
					PATH: join(root, 'bin'),
					HOME: join(root, 'home'),
					NODE_ENV: 'test',
					TEVM_SKIP_REGISTRY_CHECK: '1',
					...extra,
				},
				encoding: 'utf8',
				timeout: 30000,
			})
		fn({ root, paths, files, backup, run })
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}
const calls = (root) => readFileSync(join(root, 'calls.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
test('5db0cf7528d31c421b0ba99d4da9e500c303aee8: actual layered CLI activates one topological frontier at a time', () =>
	fixture(({ root, files, backup, run }) => {
		const result = run()
		assert.equal(result.status, 0, result.stderr)
		assert.deepEqual(
			calls(root),
			['base', 'peer', 'optional', 'consumer'].map((name) => ({
				args: ['publish', '--tag', 'fixture'],
				active: [name],
			})),
		)
		assert.deepEqual(JSON.parse(readFileSync(backup)).files, files)
	}))
test('actual layered CLI stops after failure with downstream consumers unpublished and original backup retained', () =>
	fixture(({ root, files, backup, run }) => {
		const r = run({ FAIL_ACTIVE: 'peer' })
		assert.equal(r.status, 23, r.stderr)
		assert.deepEqual(
			calls(root).map((c) => c.active),
			[['base'], ['peer']],
		)
		assert.deepEqual(JSON.parse(readFileSync(backup)).files, files)
	}))
test('missing backup and runtime cycles reject before fixture changeset executes', () => {
	fixture(({ backup, run }) => {
		const before = readFileSync(backup, 'utf8'),
			payload = JSON.parse(before)
		delete payload.files[Object.keys(payload.files)[0]]
		writeFileSync(backup, JSON.stringify(payload))
		const r = run()
		assert.notEqual(r.status, 0)
		assert.match(r.stderr, /Missing publish backup/)
	})
	fixture(
		({ run }) => {
			const r = run()
			assert.notEqual(r.status, 0)
			assert.match(r.stderr, /Runtime dependency cycle/)
		},
		{ a: { dependencies: { b: '1.0.0' } }, b: { optionalDependencies: { a: '1.0.0' } } },
	)
})
test('layer batching: 80 independent packages require one changeset process', () => {
	const graph = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`p${String(i).padStart(2, '0')}`, {}]))
	fixture(({ root, run }) => {
		const r = run()
		assert.equal(r.status, 0, r.stderr)
		assert.equal(calls(root).length, 1)
		assert.deepEqual(calls(root)[0].active, Object.keys(graph))
	}, graph)
})
