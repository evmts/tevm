import './no-typescript.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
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

const { writeArchiveManifest } = await import('../../factory/verify-publish-smoke.mjs')
const wrapper = resolve(import.meta.dirname, '../../pnpm-publish-wrapper/pnpm')
function fixture(fn, pkg = { name: '@tevm/fixture', version: '1.0.0', dependencies: { x: '^1.0.0' } }) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-wrapper-'))),
		bin = join(root, 'bin')
	try {
		mkdirSync(bin)
		mkdirSync(join(root, 'package'))
		mkdirSync(join(root, 'home'))
		writeFileSync(join(root, 'package/package.json'), JSON.stringify(pkg))
		const archive = join(root, 'input.tgz')
		execFileSync('/usr/bin/tar', ['-czf', archive, 'package'], { cwd: root })
		for (const name of ['tar', 'gzip', 'find', 'mktemp', 'rm', 'env', 'dirname'])
			symlinkSync(existsSync(`/usr/bin/${name}`) ? `/usr/bin/${name}` : `/bin/${name}`, join(bin, name))
		symlinkSync(process.execPath, join(bin, 'node'))
		function script(name, body) {
			const path = join(bin, name)
			writeFileSync(path, `#!${process.execPath}\n${body}`)
			chmodSync(path, 0o700)
			return path
		}
		const real = script(
			'fixture-pnpm',
			`const fs=require('node:fs'),p=require('node:path');fs.appendFileSync(process.env.LOG,JSON.stringify({tool:'pnpm',args:process.argv.slice(2)})+'\\n');if(process.argv[2]==='pack'){fs.copyFileSync(process.env.ARCHIVE,p.join(process.argv[4],'fixture.tgz'))}`,
		)
		script(
			'npm',
			`const fs=require('node:fs');fs.appendFileSync(process.env.LOG,JSON.stringify({tool:'npm',args:process.argv.slice(2),token:process.env.NPM_TOKEN??null,userconfig:process.env.NPM_CONFIG_USERCONFIG??null})+'\\n');if(process.env.FAIL_OIDC==='1'&&!process.env.NPM_TOKEN)process.exit(17)`,
		)
		const log = join(root, 'calls'),
			env = { PATH: bin, HOME: join(root, 'home'), TMPDIR: root, TEVM_REAL_PNPM: real, LOG: log, ARCHIVE: archive }
		const run = (args, extra = {}) =>
			runChild('/bin/bash', [wrapper, ...args], {
				cwd: root,
				env: { ...env, ...extra },
				encoding: 'utf8',
				timeout: 30000,
			})
		const calls = () =>
			existsSync(log)
				? readFileSync(log, 'utf8')
						.trim()
						.split('\n')
						.map((x) => JSON.parse(x))
				: []
		fn({ root, run, calls, env })
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}

test('production wrapper packs once, publishes exact local archive, translates flags and removes temp archive', () =>
	fixture(({ run, calls }) => {
		const result = run(['publish', '--no-git-checks', '--tag', 'next', '--access', 'public'], {
			NPM_CONFIG_PROVENANCE: 'true',
		})
		assert.equal(result.status, 0, result.stderr)
		const log = calls()
		assert.deepEqual(
			log.map((x) => x.tool),
			['pnpm', 'npm'],
		)
		assert.equal(log[0].args[0], 'pack')
		assert.deepEqual(log[1].args.slice(2), ['--tag', 'next', '--access', 'public', '--provenance'])
		assert.equal(log[1].args[0], 'publish')
		assert.equal(existsSync(log[1].args[1]), false)
		assert.equal(log[1].userconfig, '/dev/null')
		assert.equal(log[1].token, null)
	}))

test('runtime local protocols are rejected in each field before npm (12 cases)', () => {
	for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'])
		for (const protocol of ['workspace:*', 'link:../x', 'file:../x', 'portal:../x']) {
			fixture(
				({ run, calls }) => {
					const r = run(['publish'])
					assert.notEqual(r.status, 0)
					assert.match(r.stderr, /leaked specifier/)
					assert.deepEqual(
						calls().map((x) => x.tool),
						['pnpm'],
					)
				},
				{ name: 'fixture', version: '1.0.0', [field]: { x: ` ${protocol} ` } },
			)
		}
})

test('OIDC preference clears fixture token, then explicit fixture token fallback retains failure diagnosis', () =>
	fixture(({ run, calls }) => {
		const r = run(['publish', '--provenance'], {
			ACTIONS_ID_TOKEN_REQUEST_URL: 'https://fixture.invalid',
			NPM_TOKEN: 'synthetic-fixture-marker',
			FAIL_OIDC: '1',
		})
		assert.equal(r.status, 0, r.stderr)
		assert.match(r.stderr, /falling back/)
		const npm = calls().filter((x) => x.tool === 'npm')
		assert.equal(npm.length, 2)
		assert.equal(npm[0].token, null)
		assert.equal(npm[0].userconfig, '/dev/null')
		assert.equal(npm[1].token, 'synthetic-fixture-marker')
		assert.equal(npm[1].args.filter((x) => x === '--provenance').length, 1)
	}))

test('release archives set but missing or undigested fail closed without packing or npm', () => {
	for (const value of ['', '/nonexistent-fixture'])
		fixture(({ run, calls }) => {
			const r = run(['publish'], { TEVM_PUBLISH_ARCHIVE_DIR: value })
			assert.notEqual(r.status, 0)
			assert.match(r.stderr, /refusing to repack/)
			assert.deepEqual(calls(), [])
		})
})

test('nonpublication passes through and self-selected wrapper is rejected', () =>
	fixture(({ run, calls }) => {
		assert.equal(run(['--version']).status, 0)
		assert.deepEqual(calls()[0].args, ['--version'])
		const r = run(['publish'], { TEVM_REAL_PNPM: wrapper })
		assert.notEqual(r.status, 0)
		assert.match(r.stderr, /distinct pnpm/)
	}))

test('tested release archive goes through actual smoke CLI and npm fixture without repacking; altered bytes stop the next attempt', () =>
	fixture(({ root, run, calls }) => {
		const dir = join(root, 'tested')
		mkdirSync(dir)
		const archive = join(dir, 'tested.tgz'),
			bytes = readFileSync(join(root, 'input.tgz'))
		writeFileSync(archive, bytes)
		const hash = writeArchiveManifest(dir, [
			{
				archive,
				manifest: { name: '@tevm/fixture', version: '1.0.0' },
				size: bytes.length,
				integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
			},
		])
		writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@tevm/fixture', version: '1.0.0' }))
		const env = {
			TEVM_PUBLISH_ARCHIVE_DIR: dir,
			TEVM_PUBLISH_MANIFEST_SHA256: hash,
			NODE_OPTIONS: `--import ${join(import.meta.dirname, 'no-typescript.mjs')}`,
		}
		const r = run(['publish', '--tag', 'fixture'], env)
		assert.equal(r.status, 0, r.stderr)
		assert.deepEqual(
			calls().map((c) => c.tool),
			['npm'],
		)
		assert.equal(calls()[0].args[1], archive)
		const corrupt = Buffer.from(bytes)
		corrupt[0] ^= 1
		writeFileSync(archive, corrupt)
		const failed = run(['publish'], env)
		assert.notEqual(failed.status, 0)
		assert.match(failed.stderr, /differs from the bytes/)
		assert.equal(calls().length, 1)
	}))
