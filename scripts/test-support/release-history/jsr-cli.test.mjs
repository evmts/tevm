import assert from 'node:assert/strict'
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { runChild } from './child.mjs'

// Copy unmodified production modules into an otherwise empty fixture checkout.
// Their import.meta-relative sync writes can then only reach fixture tevm/jsr.json.
function fixture(fn) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-jsr-')))
	try {
		for (const path of ['scripts/factory', 'tevm', 'bin', 'home', '.changeset'])
			mkdirSync(join(root, path), { recursive: true })
		for (const path of [
			'scripts/publish-jsr.js',
			'scripts/prepare-changeset-publish.mjs',
			'scripts/factory/verify-publish-smoke.mjs',
			'scripts/factory/lib.mjs',
		])
			copyFileSync(resolve(import.meta.dirname, '../..', path.replace(/^scripts\//, '')), join(root, path))
		writeFileSync(join(root, 'package.json'), '{"type":"module"}')
		writeFileSync(join(root, 'bin/package.json'), '{"type":"commonjs"}')
		writeFileSync(
			join(root, 'tevm/package.json'),
			JSON.stringify({ name: 'tevm', version: '2.0.0', dependencies: { '@tevm/common': 'workspace:*' } }),
		)
		const original = JSON.stringify({ version: '0.0.1', imports: { unrelated: 'jsr:keep@1' } })
		writeFileSync(join(root, 'tevm/jsr.json'), original)
		const pnpm = join(root, 'bin/pnpm')
		writeFileSync(
			pnpm,
			`#!${process.execPath}\nconst fs=require('node:fs');fs.appendFileSync(process.env.LOG,JSON.stringify({args:process.argv.slice(2),cwd:process.cwd()})+'\\n');process.exit(Number(process.env.FIXTURE_STATUS||0));`,
		)
		chmodSync(pnpm, 0o700)
		const log = join(root, 'calls.jsonl'),
			run = (args = [], extra = {}) =>
				runChild(
					process.execPath,
					['--import', join(import.meta.dirname, 'no-typescript.mjs'), join(root, 'scripts/publish-jsr.js'), ...args],
					{
						cwd: root,
						env: { PATH: join(root, 'bin'), HOME: join(root, 'home'), LOG: log, ...extra },
						encoding: 'utf8',
						timeout: 30000,
					},
				)
		fn({ root, original, log, run })
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}
test('933d8b627eb47043e5b39530478aea6f76a5b403: JSR hold stops before sync or package-manager invocation', () =>
	fixture(({ root, original, log, run }) => {
		writeFileSync(join(root, '.changeset/.publish-hold'), 'fixture hold')
		const r = run(['--dry-run'])
		assert.equal(r.status, 1)
		assert.match(r.stderr, /publication is on hold/)
		assert.equal(readFileSync(join(root, 'tevm/jsr.json'), 'utf8'), original)
		assert.equal(existsSync(log), false)
	}))
test('JSR dry-run uses exact local pnpm argv with pinned CLI after actual metadata sync, no global install', () =>
	fixture(({ root, log, run }) => {
		const r = run(['--dry-run', 'ignored;touch fixture'])
		assert.equal(r.status, 0, r.stderr)
		const calls = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse)
		assert.deepEqual(calls, [
			{ args: ['dlx', 'jsr@0.16.1', 'publish', '--dry-run', '--allow-slow-types'], cwd: join(root, 'tevm') },
		])
		assert.deepEqual(JSON.parse(readFileSync(join(root, 'tevm/jsr.json'))), {
			version: '2.0.0',
			imports: { unrelated: 'jsr:keep@1', '@tevm/common': 'npm:@tevm/common@2.0.0' },
		})
	}))
test('JSR package-manager failure exits unsuccessfully without a second executable fallback', () =>
	fixture(({ log, run }) => {
		const r = run(['--dry-run'], { FIXTURE_STATUS: '19' })
		assert.equal(r.status, 1)
		assert.match(r.stderr, /Error publishing to JSR/)
		assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 1)
	}))
