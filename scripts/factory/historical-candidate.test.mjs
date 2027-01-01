import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { readCandidate, validateCandidate } from './changeset-candidate-lib.mjs'

// 678a2748dd56f83babca044640c16d824585dffe, 4c3b9a1e8d09b7fb45ab5eebdc7b9e0657fa1c98,
// a6e9ea7039dbb4fbed72d77772c9d1b518544f60: a candidate tree has neither Git nor a base branch.
const note = {
	name: 'test-only.md',
	text: '---\n---\n\nRegression coverage\n',
}

test('512 generated candidates accept current workspace edges and reject one poisoned edge', () => {
	let seed = 0x678a2748
	for (let i = 0; i < 512; i++) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const version = `1.0.0-rc.${seed}`
		const allowed = ['workspace:*', 'workspace:^', 'workspace:~', version, `^${version}`, `~${version}`]
		const packages = Array.from({ length: 8 }, (_, n) => ({
			name: `@tevm/p${n}`,
			version,
			dependencies: {},
		}))
		for (let n = 0; n < packages.length; n++)
			packages[n].dependencies[packages[(n + 1) % packages.length].name] = allowed[(i + n) % allowed.length]
		assert.deepEqual(validateCandidate({ packages, changesets: [note] }), [])
		const broken = packages[i % packages.length]
		const dependency = Object.keys(broken.dependencies)[0]
		const range = i % 2 ? 'npm:tevm@0.0.1' : '0.0.0'
		broken.dependencies[dependency] = range
		assert.deepEqual(validateCandidate({ packages, changesets: [note] }), [
			`${broken.name} must depend on the current version of ${dependency}: "${version}" vs "${range}" (use workspace:*)`,
		])
	}
})

test('production CLI validates a complete candidate tree with no VCS metadata or executables', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tevm-history-candidate-'))
	const put = async (path, text) => {
		await mkdir(dirname(join(root, path)), { recursive: true })
		await writeFile(join(root, path), text)
	}
	try {
		for (const file of ['changeset-candidate.mjs', 'changeset-candidate-lib.mjs', 'lib.mjs']) {
			await mkdir(join(root, 'scripts/factory'), { recursive: true })
			await copyFile(new URL(file, import.meta.url), join(root, 'scripts/factory', file))
		}
		await put('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n  - '!packages/ignored'\nother: true\n")
		await put('.changeset/test-only.md', note.text)
		await put('.changeset/README.md', 'Not a changeset')
		await put('.changeset/config.json', '{}')
		const manifest = {
			name: '@tevm/consumer',
			version: '1.0.0',
			dependencies: { '@tevm/a': 'workspace:*' },
			devDependencies: { '@tevm/b': '1.0.0' },
			peerDependencies: { '@tevm/c': '^1.0.0' },
			optionalDependencies: { '@tevm/d': '~1.0.0' },
		}
		for (const id of ['a', 'b', 'c', 'd'])
			await put(`packages/${id}/package.json`, JSON.stringify({ name: `@tevm/${id}`, version: '1.0.0' }))
		await put('packages/consumer/package.json', JSON.stringify(manifest))
		await put(
			'packages/ignored/package.json',
			JSON.stringify({
				name: '@tevm/ignored',
				version: '1.0.0',
				dependencies: { '@tevm/a': '0.0.0' },
			}),
		)
		const run = () =>
			execFileSync(process.execPath, [join(root, 'scripts/factory/changeset-candidate.mjs')], {
				cwd: root,
				env: { PATH: '' },
				encoding: 'utf8',
				stdio: 'pipe',
			})
		assert.match(run(), /changeset candidate ok: 1 pending changeset\(s\), 5 packages/)
		const candidate = await readCandidate(root, ['packages/a', 'packages/consumer'])
		assert.deepEqual(candidate.changesets, [note])
		assert.deepEqual(candidate.packages[1].dependencies, {
			...manifest.dependencies,
			...manifest.devDependencies,
			...manifest.peerDependencies,
			...manifest.optionalDependencies,
		})
		for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
			const bad = structuredClone(manifest)
			const name = Object.keys(bad[section])[0]
			bad[section][name] = '0.0.0'
			await put('packages/consumer/package.json', JSON.stringify(bad))
			assert.throws(run, (error) => error.status === 1 && error.stderr.includes(`${name}: "1.0.0" vs "0.0.0"`))
		}
		await put('packages/consumer/package.json', JSON.stringify(manifest))
		await put('.changeset/test-only.md', '---\n"@tevm/unknown": giant\n---\n')
		assert.throws(
			run,
			(error) =>
				error.status === 1 &&
				['not a workspace package', 'not patch, minor, or major', 'empty summary'].every((part) =>
					error.stderr.includes(part),
				),
		)
		assert.equal(await readFile(join(root, '.changeset/README.md'), 'utf8'), 'Not a changeset')
	} finally {
		await rm(root, { recursive: true, force: true })
	}
})

test('large dependency graph inspects every edge and reports all poisoned edges', {
	timeout: 10000,
}, () => {
	const packages = Array.from({ length: 3000 }, (_, n) => ({
		name: `@tevm/p${n}`,
		version: '1.0.0',
		dependencies: {
			[`@tevm/p${(n + 1) % 3000}`]: 'workspace:*',
			[`@tevm/p${(n + 2) % 3000}`]: '^1.0.0',
			[`@tevm/p${(n + 3) % 3000}`]: '0.0.0',
		},
	}))
	const findings = validateCandidate({ packages, changesets: [note] })
	assert.equal(findings.length, 3000)
	for (let n = 0; n < packages.length; n++)
		assert.equal(
			findings[n],
			`@tevm/p${n} must depend on the current version of @tevm/p${(n + 3) % 3000}: "1.0.0" vs "0.0.0" (use workspace:*)`,
		)
})
