import './no-typescript.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const { writeArchiveManifest, stagedArchive, archiveManifestDigest } = await import(
	'../../factory/verify-publish-smoke.mjs'
)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
function fixture(fn) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-archive-')))
	try {
		const dir = join(root, 'archives')
		mkdirSync(dir)
		mkdirSync(join(root, 'package'))
		const pkg = { name: '@tevm/fixture', version: '1.2.3' }
		writeFileSync(join(root, 'package/package.json'), JSON.stringify(pkg))
		writeFileSync(join(root, 'package/index.js'), 'export const value = 42\n')
		const archive = join(dir, 'fixture.tgz')
		execFileSync('/usr/bin/tar', ['-czf', archive, 'package'], { cwd: root })
		const bytes = readFileSync(archive),
			hash = writeArchiveManifest(dir, [
				{
					archive,
					manifest: pkg,
					integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
					size: bytes.length,
				},
			])
		fn({ root, dir, pkg, archive, bytes, hash })
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}

test('real tarball round trip, immutable gate manifest, unknown package and wrong version negative controls', () =>
	fixture(({ dir, pkg, archive, hash }) => {
		assert.equal(stagedArchive(dir, pkg, hash), archive)
		assert.equal(archiveManifestDigest(dir), hash)
		assert.throws(() => writeArchiveManifest(dir, []), /EEXIST/)
		assert.throws(() => stagedArchive(dir, pkg, undefined), /digest/)
		assert.throws(() => stagedArchive(dir, { ...pkg, name: '@tevm/absent' }, hash), /no archive/)
		assert.throws(() => stagedArchive(dir, { ...pkg, version: '1.2.4' }, hash), /tested version/)
		writeFileSync(join(dir, 'extra.tgz'), 'stray')
		assert.throws(() => archiveManifestDigest(dir), /did not test/)
	}))

test('same-size tampering, truncation, symlink substitution and manifest changes fail before publication', () => {
	for (const mutation of ['same-size', 'truncate', 'symlink', 'manifest'])
		fixture(({ root, dir, pkg, archive, bytes, hash }) => {
			if (mutation === 'same-size') {
				const next = Buffer.from(bytes)
				next[Math.floor(next.length / 2)] ^= 1
				writeFileSync(archive, next)
			}
			if (mutation === 'truncate') writeFileSync(archive, bytes.subarray(1))
			if (mutation === 'symlink') {
				const other = join(root, 'other.tgz')
				writeFileSync(other, bytes)
				rmSync(archive)
				symlinkSync(other, archive)
			}
			if (mutation === 'manifest')
				writeFileSync(join(dir, 'manifest.json'), `${readFileSync(join(dir, 'manifest.json'), 'utf8')} `)
			assert.throws(() => stagedArchive(dir, pkg, hash), /differs|regular file|digest/)
		})
})

test('re-digested manifest cannot authorize traversal, directories, missing files or false package identity', () => {
	for (const mutation of ['../fixture.tgz', '/tmp/fixture.tgz', 'folder.tgz', 'absent.tgz', 'wrong-identity'])
		fixture(({ dir, pkg }) => {
			const file = join(dir, 'manifest.json'),
				manifest = JSON.parse(readFileSync(file)),
				entry = manifest.packages[pkg.name]
			if (mutation === 'wrong-identity') {
				delete manifest.packages[pkg.name]
				manifest.packages['@tevm/impostor'] = entry
				pkg = { ...pkg, name: '@tevm/impostor' }
			} else {
				entry.file = mutation
				if (mutation === 'folder.tgz') mkdirSync(join(dir, mutation))
			}
			const bytes = JSON.stringify(manifest)
			writeFileSync(file, bytes)
			assert.throws(() => stagedArchive(dir, pkg, digest(bytes)), /invalid archive|regular file|contains/)
		})
})

test('deterministic archive-byte fuzz: 64 independent mutations rejected with original restored between cases', () =>
	fixture(({ dir, pkg, archive, bytes, hash }) => {
		for (let i = 0; i < 64; i++) {
			const corrupt = Buffer.from(bytes)
			corrupt[(i * 7919) % bytes.length] ^= 1 + (i % 255)
			writeFileSync(archive, corrupt)
			assert.throws(() => stagedArchive(dir, pkg, hash), /differs from the bytes/)
			writeFileSync(archive, bytes)
		}
		assert.equal(stagedArchive(dir, pkg, hash), archive)
	}))
