import assert from 'node:assert/strict'
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { runChild } from './child.mjs'

const production = resolve(import.meta.dirname, '../../publish-changesets.sh')
// The actual shell orchestrator runs; all toolchain/build/publish process boundaries
// are fixture executables. No package manager or build process can be resolved.
function fixture(fn) {
	const parent = realpathSync(mkdtempSync(join(tmpdir(), 'release-shell-'))),
		root = join(parent, 'checkout'),
		bin = join(parent, 'bin'),
		temp = join(parent, 'tmp'),
		log = join(parent, 'calls.jsonl')
	try {
		for (const path of [root, bin, temp, join(root, '.changeset'), join(parent, 'home')])
			mkdirSync(path, { recursive: true })
		for (const name of ['mkdir', 'rmdir', 'cat', 'mktemp', 'chmod', 'rm'])
			symlinkSync(existsSync(`/usr/bin/${name}`) ? `/usr/bin/${name}` : `/bin/${name}`, join(bin, name))
		const body = `const fs=require('node:fs'),path=require('node:path');const tool=path.basename(process.argv[1]),args=process.argv.slice(2);const action=tool==='node'?(args[0].includes('prepare-changeset')?(args.includes('--restore')?'restore':'prepare'):'publish'):tool==='nx'?'build':args.includes('install')?'install':'cli-build';fs.appendFileSync(process.env.LOG,JSON.stringify({action,args,archives:process.env.TEVM_PUBLISH_ARCHIVE_DIR})+'\\n');if(action==='prepare'){fs.writeFileSync('.changeset/.publish-prep-backup.json','fixture backup')}if(action==='restore'){fs.rmSync('.changeset/.publish-prep-backup.json',{force:true})}if(process.env.FAIL_STAGE===action)process.exit(23);`
		for (const tool of ['pnpm', 'nx', 'node']) {
			const path = join(bin, tool)
			writeFileSync(path, `#!${process.execPath}\n${body}`)
			chmodSync(path, 0o700)
		}
		const run = (extra = {}) =>
			runChild('/bin/bash', [production, '--tag', 'fixture'], {
				cwd: root,
				env: {
					PATH: bin,
					LC_ALL: 'C',
					HOME: join(parent, 'home'),
					TMPDIR: temp,
					LOG: log,
					NODE_ENV: 'test',
					TEVM_SKIP_REGISTRY_CHECK: '1',
					...extra,
				},
				encoding: 'utf8',
				timeout: 30000,
			})
		const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [])
		fn({ root, temp, run, calls })
	} finally {
		rmSync(parent, { recursive: true, force: true })
	}
}
test('a809ad26c684e0d3bc0abe27d80357e132f1b436: actual shell preserves exit status and restores backup/lock/archive after publisher failure', () =>
	fixture(({ root, temp, run, calls }) => {
		const r = run({ FAIL_STAGE: 'publish' })
		assert.equal(r.status, 23, r.stderr)
		assert.deepEqual(
			calls().map((x) => x.action),
			['install', 'build', 'cli-build', 'prepare', 'publish', 'restore'],
		)
		assert.deepEqual(calls()[3].args, [
			'scripts/prepare-changeset-publish.mjs',
			'--apply',
			'--ordered',
			'--check-dist',
			'--skip-registry',
		])
		assert.deepEqual(calls()[4].args, ['scripts/publish-changeset-layers.mjs', '--tag', 'fixture'])
		assert.equal(existsSync(join(root, '.changeset/.publish-prep-backup.json')), false)
		assert.equal(existsSync(join(root, '.changeset/.publish-prep-lock')), false)
		assert.deepEqual(readdirSync(temp), [])
	}))
test('publish hold, existing lock and existing backup prevent all external tool calls', () => {
	for (const kind of ['hold', 'lock', 'backup'])
		fixture(({ root, run, calls }) => {
			const path = join(
				root,
				'.changeset',
				kind === 'hold' ? '.publish-hold' : kind === 'lock' ? '.publish-prep-lock' : '.publish-prep-backup.json',
			)
			if (kind === 'lock') mkdirSync(path)
			else writeFileSync(path, 'fixture owner')
			const r = run()
			assert.equal(r.status, 1)
			const messages = {
				hold: /npm publication is on hold/,
				lock: /publish-prep-lock.*File exists/,
				backup: /Publish backup already exists/,
			}
			assert.match(r.stderr, messages[kind])
			assert.deepEqual(calls(), [])
			assert.equal(existsSync(path), true)
			if (kind === 'backup') assert.equal(existsSync(join(root, '.changeset/.publish-prep-lock')), false)
		})
})
test('each failing build boundary stops before publication and releases owned lock', () => {
	for (const stage of ['install', 'build', 'cli-build', 'prepare'])
		fixture(({ root, temp, run, calls }) => {
			const r = run({ FAIL_STAGE: stage })
			assert.equal(r.status, 23, r.stderr)
			assert.ok(!calls().some((x) => x.action === 'publish'))
			assert.equal(existsSync(join(root, '.changeset/.publish-prep-lock')), false)
			assert.deepEqual(readdirSync(temp), [])
			assert.equal(calls().at(-1).action, stage === 'prepare' ? 'restore' : stage)
		})
})
test('successful shell invocation uses same archive directory through preparation, publication and cleanup', () =>
	fixture(({ root, temp, run, calls }) => {
		const r = run()
		assert.equal(r.status, 0, r.stderr)
		const active = calls().filter((x) => ['prepare', 'publish', 'restore'].includes(x.action))
		assert.equal(active.length, 3)
		assert.equal(new Set(active.map((x) => x.archives)).size, 1)
		assert.ok(active[0].archives.startsWith(`${temp}/`))
		assert.deepEqual(readdirSync(temp), [])
		assert.deepEqual(readdirSync(join(root, '.changeset')), [])
	}))
