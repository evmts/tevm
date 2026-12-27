import './no-typescript.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const {
	parseSemver,
	satisfiesRange,
	parseWorkspacePatterns,
	discoverWorkspacePackages,
	isCoveredByNpmFiles,
	findStrayTarballs,
	syncJsr,
	validateTevmFacade,
	validatePackageManifests,
} = await import('../../prepare-changeset-publish.mjs')
const { consumerManifests, internalRangeProblems, pinnedYarn, YARN_VERSION } = await import(
	'../../factory/verify-publish-smoke.mjs'
)
function fixture(fn) {
	const root = mkdtempSync(join(tmpdir(), 'release-manifest-'))
	const write = (path, bytes) => {
		mkdirSync(join(root, path, '..'), { recursive: true })
		writeFileSync(join(root, path), bytes)
	}
	try {
		fn(root, write)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}
test('266283a08dc6eeb6a69919254a6f49e87e780c57: semver rejects leading-zero/numeric overflow/newline and preserves prerelease precedence', () => {
	for (const v of [
		'01.2.3',
		'1.02.3',
		'1.2.03',
		'1.2.3-next.01',
		'9007199254740992.0.0',
		'1.2.3\n',
		'1.2.3-',
		'1.2.3+',
	])
		assert.equal(parseSemver(v), null, v)
	for (const v of ['0.0.0', '1.2.3-next.0', '1.2.3+build.001', '1.2.3-next.999999999999999999999'])
		assert.ok(parseSemver(v), v)
	const cases = [
		['1.0.0-next.10', '^1.0.0-next.9', true],
		['1.0.0-next.2', '^1.0.0-next.9', false],
		['1.0.0', '^1.0.0-next.9', true],
		['1.0.1-next.1', '^1.0.0', false],
		['0.0.2', '^0.0.1', false],
		['0.2.8', '^0.2.3', true],
		['0.3.0', '^0.2.3', false],
		['1.3.0', '~1.2.3', false],
		['1.2.9', '~1.2.3', true],
	]
	for (const [v, r, expected] of cases) assert.equal(satisfiesRange(v, r), expected, `${v} ${r}`)
	for (let patch = 0; patch < 256; patch++) {
		assert.equal(satisfiesRange(`1.2.${patch}`, '~1.2.40'), patch >= 40)
		assert.equal(satisfiesRange(`1.3.${patch}`, '~1.2.40'), false)
	}
})
test('workspace discovery handles blank lines, quoted hashes, comments, exclusions, duplicate globs and dependency directories', () =>
	fixture((root, write) => {
		const yaml =
			"packages:\n\n  # comment\n  - 'packages/*' # public\n  - \"packages/**\"\n  - '!packages/private'\n  - 'hash#folder/*'\n\nother:\n  - ignored/*\n"
		assert.deepEqual(parseWorkspacePatterns(yaml), {
			include: ['packages/*', 'packages/**', 'hash#folder/*'],
			exclude: ['packages/private'],
		})
		write('pnpm-workspace.yaml', yaml)
		for (const path of [
			'packages/a',
			'packages/private',
			'packages/nested/b',
			'packages/a/node_modules/hidden',
			'hash#folder/c',
			'ignored/d',
		])
			write(`${path}/package.json`, JSON.stringify({ name: path, version: '1.0.0' }))
		assert.deepEqual(
			discoverWorkspacePackages(root).map((e) => e.relDir),
			['hash#folder/c', 'packages/a', 'packages/nested/b'],
		)
	}))
test('files-array exclusion order, question/globstar and hidden stray tarballs preserve packaging guard', () =>
	fixture((root, write) => {
		const files = ['dist', '!dist/private/**', 'dist/private/public.js']
		for (const [path, expected] of [
			['dist/index.js', true],
			['dist/private/secret.js', false],
			['dist/private/public.js', true],
			['src/index.js', false],
			['package.json', true],
		])
			assert.equal(isCoveredByNpmFiles(path, files), expected, path)
		assert.equal(isCoveredByNpmFiles('dist/a.js', ['dist/?.js']), true)
		assert.equal(isCoveredByNpmFiles('dist/ab.js', ['dist/?.js']), false)
		for (const path of [
			'a.tgz',
			'.hidden/archive.tgz',
			'nested/p.tgz',
			'node_modules/x.tgz',
			'vendor/y.tgz',
			'artifacts/z.tgz',
		])
			write(path, 'fixture')
		assert.deepEqual(findStrayTarballs(root), ['.hidden/archive.tgz', 'a.tgz', 'nested/p.tgz'])
	}))
test('manifest validation rejects public-to-private dependencies and unpacked entrypoints but ignores private sources', () =>
	fixture((root, write) => {
		write('a/index.js', 'export const value=1')
		const a = {
			dir: join(root, 'a'),
			manifestPath: join(root, 'a/package.json'),
			relDir: 'a',
			pkg: {
				name: '@tevm/a',
				version: '1.0.0',
				publishConfig: { access: 'public' },
				main: './index.js',
				files: ['index.js'],
				dependencies: { '@tevm/private': 'workspace:*' },
			},
		}
		const b = { ...a, relDir: 'private', pkg: { name: '@tevm/private', version: '1.0.0', private: true } }
		assert.match(validatePackageManifests([a, b], { repoRoot: root }).join('\n'), /private workspace/)
		delete a.pkg.dependencies
		assert.deepEqual(validatePackageManifests([a, b], { repoRoot: root, checkDist: true }), [])
		a.pkg.main = './missing.js'
		const problems = validatePackageManifests([a, b], { repoRoot: root, checkDist: true }).join('\n')
		assert.match(problems, /not covered/)
		assert.match(problems, /does not exist/)
	}))
test('a809ad26c684e0d3bc0abe27d80357e132f1b436: JSR synchronization drops retired aliases while preserving unrelated imports', () =>
	fixture((root, write) => {
		const pkg = {
			name: 'tevm',
			version: '2.0.0',
			exports: { '.': './index.js', './package.json': './package.json' },
			dependencies: { '@tevm/common': 'workspace:*', viem: '^2.0.0' },
			peerDependencies: { '@tevm/peer': 'workspace:^' },
		}
		write('tevm/package.json', JSON.stringify(pkg))
		write(
			'tevm/jsr.json',
			JSON.stringify({
				version: '1.0.0',
				imports: { '@tevm/retired': 'npm:retired@1', other: 'jsr:other@1' },
				exports: { '.': './index.js' },
			}),
		)
		write('tevm/index.d.ts', 'export {}')
		write('tevm/index.d.cts', 'export {}')
		assert.match(validateTevmFacade(root).join('\n'), /version|stale/)
		syncJsr(root)
		const jsr = JSON.parse(readFileSync(join(root, 'tevm/jsr.json')))
		assert.deepEqual(jsr.imports, {
			other: 'jsr:other@1',
			'@tevm/peer': 'npm:@tevm/peer@^2.0.0',
			'@tevm/common': 'npm:@tevm/common@2.0.0',
			viem: 'npm:viem@^2.0.0',
		})
		assert.equal(jsr.version, '2.0.0')
		assert.deepEqual(validateTevmFacade(root), [])
	}))
test('5db0cf7528d31c421b0ba99d4da9e500c303aee8: npm pins closure but Yarn direct imports stay limited to roots and required peers', () => {
	const names = ['tevm', '@tevm/memory-client', '@tevm/common', '@tevm/transitive', '@tevm/local-peer', 'unreachable']
	const archives = new Map(
		names.map((name) => [
			name,
			{ archive: `/fixture/${encodeURIComponent(name)}.tgz`, manifest: { name, version: '1.0.0' } },
		]),
	)
	archives.get('tevm').manifest.dependencies = { '@tevm/transitive': '^1.0.0' }
	archives.get('tevm').manifest.peerDependencies = { viem: '^2.0.0', '@tevm/local-peer': '1.0.0', optional: '^1.0.0' }
	archives.get('tevm').manifest.peerDependenciesMeta = { optional: { optional: true } }
	archives.get('@tevm/transitive').manifest.dependencies = { tevm: '1.0.0' }
	const { npm, yarn } = consumerManifests(archives, '6.0.0')
	assert.ok(npm.dependencies['@tevm/transitive'])
	assert.equal(yarn.dependencies['@tevm/transitive'], undefined)
	assert.equal(npm.dependencies.unreachable, undefined)
	assert.equal(yarn.resolutions.unreachable, undefined)
	assert.equal(yarn.dependencies.viem, '^2.0.0')
	assert.ok(yarn.dependencies['@tevm/local-peer'])
	assert.equal(yarn.dependencies.optional, undefined)
	assert.equal(yarn.devDependencies.typescript, '6.0.0')
	assert.equal(npm.overrides['@tevm/transitive'], '$@tevm/transitive')
	archives.delete('tevm')
	assert.throws(() => consumerManifests(archives, '6.0.0'), /missing/)
})
test('internal range checker prevents local archive pins from hiding incompatible dependencies across all runtime fields', () => {
	for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
		assert.equal(
			internalRangeProblems([
				{ name: 'a', version: '1.0.0', [field]: { b: '^2.0.0' } },
				{ name: 'b', version: '1.0.0' },
			]).length,
			1,
		)
		assert.deepEqual(
			internalRangeProblems([
				{ name: 'a', version: '1.0.0', [field]: { b: '^1.0.0', external: '*' } },
				{ name: 'b', version: '1.0.0' },
			]),
			[],
		)
	}
})
test('pinned Yarn refuses alternate versions and forwards arguments to the exact Corepack version', () => {
	const calls = []
	const yarn = pinnedYarn('/fixture', (...args) => {
		calls.push(args)
		return args[1].includes('--version') ? YARN_VERSION : 'fixture install'
	})
	assert.equal(yarn(['install', '--immutable'], 'fixture check'), 'fixture install')
	assert.deepEqual(calls[1].slice(0, 4), [
		'corepack',
		[`yarn@${YARN_VERSION}`, 'install', '--immutable'],
		'/fixture',
		'fixture check',
	])
	assert.equal(calls[0][4].COREPACK_ENABLE_DOWNLOAD_PROMPT, '0')
	assert.throws(() => pinnedYarn('/fixture', () => '1.22.0'), /requires Yarn/)
})
