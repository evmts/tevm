import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
	chmodSync,
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { verifyOptionalClosure } from '../verify-published-zevm.mjs'
import { checkDispatch, publish, registryPath } from './publish-npm-1x.mjs'
import {
	ARCHIVE_MANIFEST,
	archiveManifestDigest,
	consumerManifests,
	internalRangeProblems,
	pinnedYarn,
	pinnedYarnEnvironment,
	stagedArchive,
	verifyPack,
	verifyStatic,
	workspacePackages,
	YARN_VERSION,
	yarnConsumerConfig,
} from './verify-publish-smoke.mjs'

function fixture(t) {
	const root = mkdtempSync(join(tmpdir(), 'publish-smoke-test-'))
	symlinkSync(join(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'dir')
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const packages = []
	function write(path, content) {
		const file = join(root, path)
		mkdirSync(dirname(file), { recursive: true })
		writeFileSync(file, content)
	}
	function add(dir, name, exports, fields = {}) {
		const manifest = { name, version: '1.0.0', type: 'module', exports, ...fields }
		write(join(dir, 'package.json'), JSON.stringify(manifest))
		packages.push({ dir: join(root, dir), manifest })
	}
	return { root, packages, write, add }
}

function staticFixture(t) {
	const repo = fixture(t)
	repo.add('common', '@tevm/common', './dist/index.js')
	repo.write('common/tsup.config.ts', "export default { entry: ['src/index.ts'] }")
	repo.write('common/src/index.ts', "export type { Chain } from 'viem'; export { foundry } from 'viem/chains';")
	repo.add('errors', '@tevm/errors', {
		'.': { import: { types: './dist/index.d.ts', default: './dist/index.js' }, require: './dist/index.cjs' },
		'./client': './dist/client.js',
	})
	repo.write('errors/dist/index.js', "export * from './client.js';")
	repo.write('errors/dist/client.js', 'export class NoSignerAvailableError extends Error {}')
	repo.write('errors/dist/index.cjs', "Object.defineProperty(exports, 'NoSignerAvailableError', { get: () => Error });")
	repo.write('errors/dist/index.d.ts', 'export declare class NoSignerAvailableError extends Error {}')
	repo.add('actions', '@tevm/actions', './dist/index.js')
	repo.write(
		'actions/dist/index.js',
		"import { NoSignerAvailableError as SignerError } from '@tevm/errors'; export const error = new SignerError();",
	)
	repo.write(
		'actions/dist/index.cjs',
		"const errors = require('@tevm/errors'); exports.error = new errors.NoSignerAvailableError();",
	)
	repo.write('actions/dist/index.d.ts', "export type ErrorType = import('@tevm/errors').NoSignerAvailableError;")
	return repo
}

test('checks local build entries, ESM star re-exports, CJS property access, and declarations', (t) => {
	const { root, packages } = staticFixture(t)
	const result = verifyStatic(root, packages)
	assert.deepEqual(result.findings, [])
	assert.equal(result.builtCount, 7)
	assert.equal(result.commonEntry, 'common/src/index.ts')
	assert.match(result.viemVersion, /^2\./)
})

test('reports stale symbols by file and export condition and rejects absent subpaths', (t) => {
	const { root, packages, write } = staticFixture(t)
	write('errors/dist/index.js', "export { WrongError as NoSignerAvailableError } from './client.js';")
	write('errors/dist/client.js', 'export class DifferentError extends Error {}')
	write('errors/dist/index.cjs', 'exports.DifferentError = Error;')
	write('errors/dist/index.d.ts', 'export declare class DifferentError extends Error {}')
	write(
		'actions/dist/chunk.js',
		"import * as errors from '@tevm/errors'; export const error = new errors.NoSignerAvailableError(); export { default } from '@tevm/errors/private';",
	)
	assert.deepEqual(verifyStatic(root, packages).findings, [
		'actions/dist/chunk.js: import @tevm/errors: missing export "NoSignerAvailableError"',
		'actions/dist/chunk.js: import @tevm/errors/private: cannot resolve workspace export',
		'actions/dist/index.cjs: require @tevm/errors: missing export "NoSignerAvailableError"',
		'actions/dist/index.d.ts: import types @tevm/errors: missing export "NoSignerAvailableError"',
		'actions/dist/index.js: import @tevm/errors: missing export "NoSignerAvailableError"',
	])
})

test('checks the actual common package when built and reports orphan viem exports', (t) => {
	const { root, packages, write } = staticFixture(t)
	write('common/dist/index.js', "export { noSuchViemChain as tevmDefault } from 'viem/chains';")
	const result = verifyStatic(root, packages)
	assert.equal(result.commonEntry, 'common/dist/index.js')
	assert.equal(result.findings.length, 1)
	assert.match(
		result.findings[0],
		/@tevm\/common against installed viem.+?ESM import @tevm\/common:[\s\S]+noSuchViemChain/,
	)
})

test('reports an undeclared build output and a nested tarball, and ignores dependency contents', (t) => {
	const { root, packages, write } = staticFixture(t)
	packages[0].manifest.exports = './dist/typo.js'
	write('errors/.artifacts/stale.tgz', '')
	write('errors/node_modules/ignored.tgz', '')
	assert.deepEqual(verifyStatic(root, packages).findings, [
		'@tevm/common exports .: missing target ./dist/typo.js',
		'errors/.artifacts/stale.tgz: stray tarball',
		'@tevm/common against installed viem: missing ESM entry ./dist/typo.js',
	])
})

const dualExports = {
	import: { types: './index.d.ts', default: './index.js' },
	require: { types: './index.d.cts', default: './index.cjs' },
}
// The Yarn consumer needs Yarn 4.19.0 and the TypeScript package from the network.
const yarnPnp = process.env.TEVM_TEST_YARN_PNP === '1'
const skipYarnPnp = !yarnPnp && 'set TEVM_TEST_YARN_PNP=1 on a host with registry access'

function packFixture(t) {
	const repo = fixture(t)
	repo.write('package.json', JSON.stringify({ name: 'smoke-test-workspace', private: true }))
	repo.write('pnpm-workspace.yaml', 'packages:\n  - common\n  - facade\n  - memory-client\n  - runner\n')
	repo.add('common', '@tevm/common', dualExports)
	repo.write(
		'common/index.js',
		'globalThis.commonLoaded = true; export const tevmDefault = { id: 31337 }; export const getBlockNumber = () => Promise.resolve(0n);',
	)
	repo.write(
		'common/index.cjs',
		'globalThis.commonLoaded = true; exports.tevmDefault = { id: 31337 }; exports.getBlockNumber = () => Promise.resolve(0n);',
	)
	for (const extension of ['ts', 'cts']) {
		repo.write(
			`common/index.d.${extension}`,
			'export declare const tevmDefault: { id: number }; export declare function getBlockNumber(): Promise<bigint>;',
		)
	}
	// pnpm pack reads the version behind workspace:^ from the dependent's node_modules.
	function dependent(dir, name) {
		repo.add(dir, name, dualExports, { dependencies: { '@tevm/common': 'workspace:^' } })
		mkdirSync(join(repo.root, dir, 'node_modules/@tevm'), { recursive: true })
		symlinkSync(join(repo.root, 'common'), join(repo.root, dir, 'node_modules/@tevm/common'), 'dir')
		for (const extension of ['ts', 'cts']) {
			repo.write(
				`${dir}/index.d.${extension}`,
				'export declare function createMemoryClient(): { getBlockNumber(): Promise<bigint> };',
			)
		}
	}
	dependent('facade', 'tevm')
	repo.write(
		'facade/index.js',
		"if (globalThis.commonLoaded) throw new Error('common loaded before facade'); const { getBlockNumber } = await import('@tevm/common'); export const createMemoryClient = () => ({ getBlockNumber });",
	)
	repo.write(
		'facade/index.cjs',
		"if (globalThis.commonLoaded) throw new Error('common loaded before facade'); const { getBlockNumber } = require('@tevm/common'); exports.createMemoryClient = () => ({ getBlockNumber });",
	)
	dependent('memory-client', '@tevm/memory-client')
	repo.write(
		'memory-client/index.js',
		"import { getBlockNumber } from '@tevm/common'; export const createMemoryClient = () => ({ getBlockNumber });",
	)
	repo.write(
		'memory-client/index.cjs',
		"const { getBlockNumber } = require('@tevm/common'); exports.createMemoryClient = () => ({ getBlockNumber });",
	)
	return repo
}

function archiveDir(t) {
	const dir = mkdtempSync(join(tmpdir(), 'publish-smoke-archives-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	return dir
}

test('packs and consumes local tarballs of every root through npm runtime and type conditions', (t) => {
	const { root } = packFixture(t)
	assert.equal(verifyPack(root, workspacePackages(root), root, { yarn: false }), 3)
})

test('fails when a direct root package breaks even though the facade still works', (t) => {
	const { root, write } = packFixture(t)
	write(
		'memory-client/index.cjs',
		"exports.createMemoryClient = () => ({ getBlockNumber: async () => 'not a bigint' });",
	)
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { yarn: false }),
		/npm consumer runtime smoke-memory-client\.cjs/,
	)
	write(
		'memory-client/index.cjs',
		"const { getBlockNumber } = require('@tevm/common'); exports.createMemoryClient = () => ({ getBlockNumber });",
	)
	write(
		'common/index.d.cts',
		'export declare const tevmDefault: any; export declare function getBlockNumber(): Promise<bigint>;',
	)
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { yarn: false }),
		/npm consumer ESM and CJS type resolution: [\s\S]*types-common\.cts/,
	)
})

test('consumes the same tarballs through strict Yarn Plug-n-Play and rejects an undeclared import', {
	skip: skipYarnPnp,
}, (t) => {
	const { root, write } = packFixture(t)
	assert.equal(verifyPack(root, workspacePackages(root), root), 3)
	// npm hoists the undeclared package beside the facade. Plug'n'Play refuses it.
	write(
		'facade/index.cjs',
		"const { getBlockNumber } = require('@tevm/common'); require('@tevm/memory-client'); exports.createMemoryClient = () => ({ getBlockNumber });",
	)
	assert.equal(verifyPack(root, workspacePackages(root), root, { yarn: false }), 3)
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root),
		/Yarn Plug'n'Play consumer runtime smoke-tevm\.cjs: [\s\S]*@tevm\/memory-client/,
	)
})

test('the Yarn consumer installs an engine and platform package published a moment ago', {
	skip: skipYarnPnp,
}, async (t) => {
	const dir = archiveDir(t)
	const packages = new Map()
	const server = createServer((request, response) => {
		const [requested, tarball] = decodeURIComponent(request.url.slice(1)).split('/-/')
		const pkg = packages.get(requested)
		if (!pkg) return response.writeHead(404).end()
		response.setHeader('X-Content-Type-Options', 'nosniff')
		if (tarball) return response.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(pkg.bytes)
		const { manifest, bytes, time } = pkg
		const { name } = manifest
		response.setHeader('Content-Type', 'application/json')
		const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`
		const dist = { tarball: `${url}/${name}/-/package.tgz`, integrity }
		response.end(
			JSON.stringify({ name, 'dist-tags': {}, versions: { '9.9.9': { ...manifest, dist } }, time: { '9.9.9': time } }),
		)
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	t.after(() => server.close())
	const url = `http://127.0.0.1:${server.address().port}`
	for (const [name, dependencies] of [
		['@evmts/zevm', { '@evmts/zevm-linux-x64-gnu': '9.9.9' }],
		['@evmts/zevm-linux-x64-gnu', {}],
		['unrelated', {}],
	]) {
		const manifest = { name, version: '9.9.9', dependencies }
		mkdirSync(join(dir, 'package'), { recursive: true })
		writeFileSync(join(dir, 'package/package.json'), JSON.stringify(manifest))
		execFileSync('tar', ['-czf', 'package.tgz', 'package'], { cwd: dir })
		packages.set(name, { manifest, bytes: readFileSync(join(dir, 'package.tgz')), time: new Date().toISOString() })
	}
	const install = (dependency) => {
		const cwd = join(dir, dependency.replace('/', '-'))
		mkdirSync(cwd)
		writeFileSync(join(cwd, 'yarn.lock'), '')
		writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, dependencies: { [dependency]: '9.9.9' } }))
		writeFileSync(
			join(cwd, '.yarnrc.yml'),
			`${yarnConsumerConfig}npmRegistryServer: ${url}\nunsafeHttpWhitelist: [127.0.0.1]\n`,
		)
		return promisify(execFile)('corepack', [`yarn@${YARN_VERSION}`, 'install'], {
			cwd,
			env: pinnedYarnEnvironment(),
		})
	}
	await install('@evmts/zevm')
	// The exemption stays narrow: any other new package is still refused.
	await assert.rejects(install('unrelated'), ({ stdout }) => /unrelated@npm:9\.9\.9: .*quarantined/.test(stdout))
})

test('checks the Corepack Yarn release before running any consumer command', () => {
	const calls = []
	const execute = (bin, args) => {
		calls.push([bin, ...args])
		return args.includes('--version') ? YARN_VERSION : 'consumer complete'
	}
	assert.throws(() => pinnedYarn('/consumer', () => '1.22.22'), /requires Yarn 4\.19\.0; Corepack reports 1\.22\.22/)
	assert.equal(pinnedYarn('/consumer', execute)(['node', 'smoke.mjs'], 'run consumer'), 'consumer complete')
	assert.deepEqual(calls, [
		['corepack', `yarn@${YARN_VERSION}`, '--version'],
		['corepack', `yarn@${YARN_VERSION}`, 'node', 'smoke.mjs'],
	])
})

test('pins every local candidate in both consumers and lists only roots and their peers for Yarn', () => {
	const pkg = (name, fields = {}) => [
		name,
		{ archive: `/archives/${name.replaceAll('/', '-')}.tgz`, manifest: { name, version: '2.0.0', ...fields } },
	]
	const archives = new Map([
		pkg('tevm', {
			dependencies: { '@tevm/memory-client': '^2.0.0', '@tevm/common': '^2.0.0' },
			peerDependencies: { viem: '^2.58.10', react: '>=18' },
			peerDependenciesMeta: { react: { optional: true } },
		}),
		pkg('@tevm/memory-client', { dependencies: { '@tevm/node': '^2.0.0' }, peerDependencies: { viem: '^2.58.10' } }),
		pkg('@tevm/common', { dependencies: { viem: '^2.58.10' } }),
		pkg('@tevm/node', { optionalDependencies: { '@evmts/zevm': '0.2.0' } }),
		pkg('@tevm/unreachable'),
	])
	const local = ['tevm', '@tevm/memory-client', '@tevm/common', '@tevm/node']
	const file = (name) => `file:${archives.get(name).archive}`
	const { npm, yarn } = consumerManifests(archives, '5.9.9')
	assert.deepEqual(Object.keys(npm.dependencies).sort(), [...local, 'viem'].sort())
	assert.deepEqual(npm.overrides, Object.fromEntries(local.map((name) => [name, `$${name}`])))
	assert.equal(npm.dependencies['@tevm/node'], file('@tevm/node'))
	assert.equal(yarn.packageManager, `yarn@${YARN_VERSION}`)
	assert.deepEqual(yarn.dependencies, {
		viem: '^2.58.10',
		tevm: file('tevm'),
		'@tevm/memory-client': file('@tevm/memory-client'),
		'@tevm/common': file('@tevm/common'),
	})
	assert.deepEqual(yarn.resolutions, Object.fromEntries(local.map((name) => [name, file(name)])))
	assert.deepEqual(yarn.devDependencies, { typescript: '5.9.9' })
	archives.delete('@tevm/memory-client')
	assert.throws(() => consumerManifests(archives, '5.9.9'), /publishable @tevm\/memory-client package is missing/)
})

test('rejects floating prerelease siblings even when the only staged candidate satisfies the range', () => {
	const version = '1.0.0-next.149'
	const consumer = {
		name: 'tevm',
		version,
		dependencies: { '@tevm/actions': '^1.0.0-next.149' },
		optionalDependencies: { '@tevm/node': '~1.0.0-next.149' },
		peerDependencies: { '@tevm/errors': '^1.0.0-next.149' },
	}
	const siblings = ['@tevm/actions', '@tevm/node', '@tevm/errors'].map((name) => ({ name, version }))
	assert.deepEqual(internalRangeProblems([consumer, ...siblings]), [
		'tevm dependencies.@tevm/actions: pin the packed prerelease to 1.0.0-next.149, found "^1.0.0-next.149"',
		'tevm optionalDependencies.@tevm/node: pin the packed prerelease to 1.0.0-next.149, found "~1.0.0-next.149"',
	])
	consumer.dependencies['@tevm/actions'] = version
	consumer.optionalDependencies['@tevm/node'] = version
	assert.deepEqual(internalRangeProblems([consumer, ...siblings]), [])
})

test('reports an internal range that the pinned consumers would hide', (t) => {
	assert.deepEqual(
		internalRangeProblems([
			{
				name: 'tevm',
				version: '2.0.0',
				dependencies: { '@tevm/node': '^2.0.0', '@tevm/errors': '^1.9.0', viem: '>=2' },
			},
			{ name: '@tevm/node', version: '2.0.0', peerDependencies: { '@tevm/errors': '2.0.0-rc.1' } },
			{ name: '@tevm/errors', version: '2.0.0', optionalDependencies: { tevm: '~2.0.0' } },
		]),
		[
			'tevm dependencies.@tevm/errors: range "^1.9.0" excludes the packed candidate 2.0.0',
			'@tevm/node peerDependencies.@tevm/errors: range "2.0.0-rc.1" excludes the packed candidate 2.0.0',
		],
	)
	// pnpm writes an explicit workspace range as given, so a stale one reaches the archive.
	const { root, packages, write } = packFixture(t)
	const facade = packages.find(({ manifest }) => manifest.name === 'tevm').manifest
	write('facade/package.json', JSON.stringify({ ...facade, dependencies: { '@tevm/common': 'workspace:^0.9.0' } }))
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { yarn: false }),
		/tevm dependencies\.@tevm\/common: range "\^0\.9\.0" excludes the packed candidate 1\.0\.0/,
	)
})

test('a failed registry consumer leaves no publishable manifest or archives', (t) => {
	const { root } = packFixture(t)
	const kept = archiveDir(t)
	const registry = (dir) => {
		assert.equal(dir, realpathSync(kept))
		assert.equal(readdirSync(dir).filter((name) => name.endsWith('.tgz')).length, 3)
		assert.equal(readdirSync(dir).includes(ARCHIVE_MANIFEST), false)
		throw new Error('consumer rejected candidate')
	}
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { archiveDir: kept, yarn: false, registry }),
		/consumer rejected candidate/,
	)
	assert.deepEqual(readdirSync(kept), [])
})

test('keeps the tested archives beside a manifest and rejects any later difference', (t) => {
	const { root } = packFixture(t)
	const kept = archiveDir(t)
	assert.equal(verifyPack(root, workspacePackages(root), root, { archiveDir: kept, yarn: false }), 3)
	const digest = archiveManifestDigest(kept)
	const manifestPath = join(kept, ARCHIVE_MANIFEST)
	const { packages } = JSON.parse(readFileSync(manifestPath, 'utf8'))
	assert.deepEqual(Object.keys(packages).sort(), ['@tevm/common', '@tevm/memory-client', 'tevm'])
	assert.deepEqual(
		readdirSync(kept).sort(),
		[ARCHIVE_MANIFEST, ...Object.values(packages).map(({ file }) => file)].sort(),
	)
	const tevm = { name: 'tevm', version: '1.0.0' }
	const archive = stagedArchive(kept, tevm, digest)
	assert.equal(archive, join(realpathSync(kept), packages.tevm.file))
	assert.equal(statSync(archive).size, packages.tevm.size)

	assert.throws(
		() => stagedArchive(kept, { ...tevm, version: '1.0.1' }, digest),
		/differs from the tested version 1\.0\.0/,
	)
	assert.throws(() => stagedArchive(kept, { name: '@tevm/absent', version: '1.0.0' }, digest), /no archive tested/)
	assert.throws(() => stagedArchive(kept, tevm, undefined), /does not match the digest/)
	assert.throws(
		() =>
			stagedArchive(
				kept,
				tevm,
				digest.replace(/^./, (c) => (c === '0' ? '1' : '0')),
			),
		/does not match the digest/,
	)

	writeFileSync(join(kept, 'untested.tgz'), '')
	assert.throws(() => archiveManifestDigest(kept), /files the gate did not test: untested\.tgz/)
	rmSync(join(kept, 'untested.tgz'))

	const original = readFileSync(manifestPath, 'utf8')
	writeFileSync(manifestPath, original.replace(packages.tevm.integrity, packages['@tevm/common'].integrity))
	assert.throws(() => stagedArchive(kept, tevm, digest), /does not match the digest/)
	writeFileSync(manifestPath, original)

	copyFileSync(join(kept, packages['@tevm/common'].file), archive)
	assert.throws(() => stagedArchive(kept, tevm, digest), /differs from the bytes the pre-promotion gate tested/)
	assert.throws(() => archiveManifestDigest(kept), /differs from the bytes the pre-promotion gate tested/)
})

test('leaves no archive or manifest behind when a consumer fails', (t) => {
	const { root, write } = packFixture(t)
	write(
		'common/index.js',
		'export const tevmDefault = { id: 1 }; export const getBlockNumber = () => Promise.resolve(0n);',
	)
	const kept = archiveDir(t)
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { archiveDir: kept, yarn: false }),
		/npm consumer runtime smoke-common\.mjs/,
	)
	assert.deepEqual(readdirSync(kept), [])
	assert.throws(
		() => stagedArchive(kept, { name: 'tevm', version: '1.0.0' }, 'a'.repeat(64)),
		/pre-promotion gate did not pass/,
	)
})

test('accepts only an empty private archive directory outside the checkout', (t) => {
	const { root } = packFixture(t)
	const packages = workspacePackages(root)
	const within = join(root, 'archives')
	mkdirSync(within, { mode: 0o700 })
	assert.throws(
		() => verifyPack(root, packages, root, { archiveDir: within, yarn: false }),
		/must be outside the checkout/,
	)
	const kept = archiveDir(t)
	chmodSync(kept, 0o755)
	assert.throws(
		() => verifyPack(root, packages, root, { archiveDir: kept, yarn: false }),
		/owned by this user with mode 0700/,
	)
	chmodSync(kept, 0o700)
	writeFileSync(join(kept, 'stale.tgz'), '')
	assert.throws(() => verifyPack(root, packages, root, { archiveDir: kept, yarn: false }), /must be empty/)
	assert.deepEqual(readdirSync(kept), ['stale.tgz'])
})

function registry(packages) {
	const requests = []
	const fetchImpl = async (url, { method = 'GET' } = {}) => {
		requests.push(`${method} ${url}`)
		const body = packages[url]
		return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body }
	}
	return { requests, options: { registryUrl: 'https://registry.example/', fetchImpl } }
}
function published(name, version, optionalDependencies) {
	const base = `https://registry.example/${encodeURIComponent(name)}`
	const tarball = `https://registry.example/${name}/-/${name.split('/').pop()}-${version}.tgz`
	return {
		[`${base}/${version}`]: { name, version, optionalDependencies, dist: { tarball, integrity: 'sha512-AAAA' } },
		[tarball]: {},
	}
}

test('checks metadata and one HEAD request for every published optional native package', async () => {
	const platforms = { '@evmts/zevm-linux-x64-gnu': '0.2.0', '@evmts/zevm-darwin-arm64': '0.2.0' }
	const { requests, options } = registry({
		...published('@evmts/zevm', '0.2.0', platforms),
		...published('@evmts/zevm-linux-x64-gnu', '0.2.0'),
		...published('@evmts/zevm-darwin-arm64', '0.2.0'),
	})
	assert.deepEqual(await verifyOptionalClosure('@evmts/zevm', '0.2.0', options), [
		'@evmts/zevm@0.2.0',
		'@evmts/zevm-linux-x64-gnu@0.2.0',
		'@evmts/zevm-darwin-arm64@0.2.0',
	])
	assert.deepEqual(requests, [
		'GET https://registry.example/%40evmts%2Fzevm/0.2.0',
		'HEAD https://registry.example/@evmts/zevm/-/zevm-0.2.0.tgz',
		'GET https://registry.example/%40evmts%2Fzevm-linux-x64-gnu/0.2.0',
		'HEAD https://registry.example/@evmts/zevm-linux-x64-gnu/-/zevm-linux-x64-gnu-0.2.0.tgz',
		'GET https://registry.example/%40evmts%2Fzevm-darwin-arm64/0.2.0',
		'HEAD https://registry.example/@evmts/zevm-darwin-arm64/-/zevm-darwin-arm64-0.2.0.tgz',
	])
})

test('reports each missing, unpinned, mislabelled, or archive-less optional native package', async () => {
	const linux = published('@evmts/zevm-linux-x64-gnu', '0.2.0')
	const wrong = published('@evmts/zevm-win32-x64-msvc', '0.2.0')
	wrong['https://registry.example/%40evmts%2Fzevm-win32-x64-msvc/0.2.0'].version = '0.1.0'
	const foreign = published('@evmts/zevm-linux-arm64-gnu', '0.2.0')
	foreign['https://registry.example/%40evmts%2Fzevm-linux-arm64-gnu/0.2.0'].dist = {
		tarball: 'https://elsewhere.example/zevm.tgz',
	}
	const { options } = registry({
		...published('@evmts/zevm', '0.2.0', {
			'@evmts/zevm-linux-x64-gnu': '0.2.0',
			'@evmts/zevm-darwin-arm64': '0.2.0',
			'@evmts/zevm-darwin-x64': '^0.2.0',
			'@evmts/zevm-win32-x64-msvc': '0.2.0',
			'@evmts/zevm-linux-arm64-gnu': '0.2.0',
		}),
		...linux,
		...wrong,
		...foreign,
	})
	const failed = await verifyOptionalClosure('@evmts/zevm', '0.2.0', {
		...options,
		fetchImpl: (url, init) =>
			url === Object.keys(linux)[1] ? Promise.resolve({ ok: false, status: 404 }) : options.fetchImpl(url, init),
	}).then(
		() => assert.fail('an incomplete closure passed'),
		(error) => error.message.split('\n'),
	)
	assert.deepEqual(failed, [
		'Published optional dependency closure of @evmts/zevm@0.2.0 is incomplete:',
		'@evmts/zevm-linux-x64-gnu@0.2.0: archive https://registry.example/@evmts/zevm-linux-x64-gnu/-/zevm-linux-x64-gnu-0.2.0.tgz returned HTTP 404',
		'@evmts/zevm-darwin-arm64@0.2.0 (optional dependency of @evmts/zevm@0.2.0): registry metadata returned HTTP 404',
		'@evmts/zevm@0.2.0: @evmts/zevm-darwin-x64 must pin one exact version, got "^0.2.0"',
		'@evmts/zevm-win32-x64-msvc@0.2.0: registry metadata describes @evmts/zevm-win32-x64-msvc@0.1.0',
		'@evmts/zevm-linux-arm64-gnu@0.2.0: archive URL "https://elsewhere.example/zevm.tgz" is not on https://registry.example',
		'@evmts/zevm-linux-arm64-gnu@0.2.0: registry metadata has no sha512 integrity',
	])
})

test('rejects an exports target excluded from the packed file list', (t) => {
	const { root, packages, write } = packFixture(t)
	const manifest = { ...packages[0].manifest, files: ['other.js'] }
	write('common/package.json', JSON.stringify(manifest))
	write('common/other.js', 'export {}')
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { yarn: false }),
		/@tevm\/common exports \. \(import\/default\): missing target \.\/index\.js/,
	)
})

test('checks every declared entry point of the packed, unscoped tevm-run', (t) => {
	const { root, add, write } = packFixture(t)
	add('runner', 'tevm-run', './index.js', {
		files: ['index.js'],
		bin: { 'tevm-run': 'cli.js' },
		main: 'main.cjs',
		module: 'esm.js',
		types: 'index.d.ts',
	})
	write('runner/index.js', 'export {}')
	// Each entry exists locally, but only the export and npm's mandatory main/bin files are shipped.
	for (const file of ['cli.js', 'main.cjs', 'esm.js', 'index.d.ts']) write(`runner/${file}`, '')
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { yarn: false }),
		(error) => error.message.includes('tevm-run module:') && error.message.includes('tevm-run types:'),
	)
	rmSync(join(root, 'runner/cli.js'))
	rmSync(join(root, 'runner/main.cjs'))
	assert.throws(
		() => verifyPack(root, workspacePackages(root), root, { yarn: false }),
		(error) => error.message.includes('tevm-run bin.tevm-run:') && error.message.includes('tevm-run main:'),
	)
})

test('encode the scope separator but preserve the viem dist-tag path', () => {
	assert.equal(registryPath('viem'), 'viem/latest')
	assert.equal(registryPath('tevm'), 'tevm')
	assert.equal(registryPath('@tevm/common'), '@tevm%2fcommon')
	assert.throws(() => registryPath('viem/latest'))
})

test('only the reviewed maintenance dispatch can use the 1.x publisher', () => {
	const env = {
		GITHUB_REPOSITORY: 'evmts/tevm',
		GITHUB_EVENT_NAME: 'workflow_dispatch',
		GITHUB_REF: 'refs/heads/main',
		GITHUB_WORKFLOW_REF: 'evmts/tevm/.github/workflows/release.yml@refs/heads/main',
		GITHUB_SHA: 'head',
		ACTIONS_ID_TOKEN_REQUEST_URL: 'available',
		ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'available',
	}
	const hold = readFileSync(new URL('../../.changeset/.publish-hold', import.meta.url), 'utf8')
	checkDispatch(env, hold, 'head')
	for (const key of Object.keys(env)) {
		assert.throws(() => checkDispatch({ ...env, [key]: '' }, hold, 'head'))
	}
	assert.throws(() => checkDispatch({ ...env, NODE_AUTH_TOKEN: 'present' }, hold, 'head'))
	assert.throws(() => checkDispatch(env, hold, 'other'))
	assert.throws(() => checkDispatch(env, '', 'head'))
	assert.throws(() => checkDispatch(env, `${hold}Additional hold\n`, 'head'))
})

function maintenanceRegistry() {
	const version = '1.0.0-next.150'
	const packages = {
		'@tevm/common': {
			name: '@tevm/common',
			'dist-tags': { latest: '1.0.0-next.148' },
			versions: {},
		},
		tevm: { name: 'tevm', 'dist-tags': { latest: '1.0.0-next.149' }, versions: {} },
	}
	const calls = []
	function npm(...args) {
		calls.push(args)
		if (args[0] === 'dist-tag') {
			packages.tevm['dist-tags'].latest = version
			return
		}
		const common = args[1].startsWith('tevm-common')
		const pkg = common ? packages['@tevm/common'] : packages.tevm
		const integrity = common
			? 'sha512-zQJq+nqYPZLVLXZPkxHvtBcgDn/65C3uR7iTYyzBppbKlEk/Qv+n4FU600QIq50AJF9L5AQWFDhaYhjKvYqzXQ=='
			: 'sha512-+M7CdYiwRC1AvZ7UH0UidEiZCal0np87IyZbDKti7Ll8+M07jAZucWwe8jhfdx6cdRsrbb8qfgCzycl3WDEzng=='
		pkg.versions[version] = { dist: { integrity } }
		pkg['dist-tags']['compat-1x'] = version
	}
	return { packages, calls, npm, catalog: (name) => packages[name], wait: async () => {} }
}

test('stage common first, check both archives and promote only tevm', async () => {
	const registry = maintenanceRegistry()
	await publish(registry)
	const flags = ['--ignore-scripts', '--access', 'public', '--provenance', '--tag', 'compat-1x']
	assert.deepEqual(registry.calls, [
		['publish', 'tevm-common-1.0.0-next.150.tgz', ...flags],
		['publish', 'tevm-1.0.0-next.150.tgz', ...flags],
		['dist-tag', 'add', 'tevm@1.0.0-next.150', 'latest'],
	])
	await assert.rejects(publish(registry))
	assert.equal(registry.calls.length, 3)
})

test('a conflict in either package blocks all writes, and a bad upload blocks promotion', async () => {
	for (const name of ['@tevm/common', 'tevm']) {
		const registry = maintenanceRegistry()
		const pkg = registry.packages[name]
		pkg.versions['1.0.0-next.150'] = { dist: { integrity: 'wrong' } }
		await assert.rejects(publish(registry))
		assert.equal(registry.calls.length, 0)
		delete pkg.versions['1.0.0-next.150']
		const npm = (...args) => {
			registry.npm(...args)
			const uploaded = pkg.versions['1.0.0-next.150']
			if (uploaded) uploaded.dist.integrity = 'changed'
		}
		await assert.rejects(publish({ ...registry, npm }))
		assert.equal(registry.calls.length, name === 'tevm' ? 2 : 1)
	}
})

test('retry a partial release without republishing matching bytes', async () => {
	const registry = maintenanceRegistry()
	registry.npm('publish', 'tevm-common-1.0.0-next.150.tgz')
	await publish(registry)
	assert.equal(registry.calls.length, 3)
	assert.equal(registry.calls[1][1], 'tevm-1.0.0-next.150.tgz')
})
