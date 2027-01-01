import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { verifyVersions, versions } from './consumer-versions.mjs'
import { compatibilityManifest, repairFacadeTypes, sources, useLegacyChains } from './npm-1x.mjs'

const output = process.argv[2]
assert.ok(output, 'Usage: node scripts/factory/verify-npm-1x.mjs <new-output-directory>')
const registry = 'https://registry.npmjs.org'
const execute = promisify(execFile)
const integrity = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
const example = readme.match(/<!-- registry-example -->\s*```js\n([\s\S]*?)\n```/)?.[1]
assert.ok(example, 'Missing registry example in README.md')

const consumerTypes = `import { createMemoryClient } from 'tevm'
import { createCommon, mainnet } from 'tevm/common'
import { parseEther } from 'viem'
import { mainnet as appChain } from 'viem/chains'

createMemoryClient({ common: mainnet })
const client = createMemoryClient({ common: createCommon({ ...appChain }), miningConfig: { type: 'manual' } })
const address = '0x1111111111111111111111111111111111111111'
await client.tevmSetAccount({ address, balance: parseEther('1') })
const balance: bigint = await client.getBalance({ address })
`

const root = mkdtempSync(join(tmpdir(), 'tevm-1x-'))
const env = { PATH: process.env.PATH, HOME: root }

async function get(path) {
	const response = await fetch(`${registry}/${path}`, { signal: AbortSignal.timeout(60_000) })
	assert.ok(response.ok, `${path}: HTTP ${response.status}`)
	return response
}

async function prepare(name, source) {
	const id = name.split('/').at(-1)
	const dir = join(root, id)
	mkdirSync(dir)
	const bytes = Buffer.from(await (await get(`${name}/-/${id}-${source.version}.tgz`)).arrayBuffer())
	assert.equal(integrity(bytes), source.integrity)
	execFileSync('tar', ['xzf', '-'], { cwd: dir, input: bytes })
	const file = join(dir, 'package/package.json')
	const original = JSON.parse(readFileSync(file))
	assert.equal(original.name, name)
	const pkg = compatibilityManifest(original)
	writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`)
	if (name === '@tevm/common') {
		for (const entry of ['index.js', 'index.cjs']) {
			const path = join(dir, 'package/dist', entry)
			writeFileSync(path, useLegacyChains(readFileSync(path, 'utf8')))
		}
	} else {
		for (const entry of ['index.d.ts', 'index.d.cts']) {
			const path = join(dir, 'package', entry)
			writeFileSync(path, repairFacadeTypes(readFileSync(path, 'utf8')))
		}
	}
	const archive = execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', dir], {
		cwd: join(dir, 'package'),
		env,
		encoding: 'utf8',
	}).trim()
	const tarball = join(dir, archive)
	// A repack must preserve every file, including the built JS and declarations.
	mkdirSync(join(dir, 'repacked'))
	execFileSync('tar', ['xzf', tarball], { cwd: join(dir, 'repacked') })
	execFileSync('diff', ['-r', 'package', 'repacked/package'], { cwd: dir })
	const data = readFileSync(tarball)
	return { pkg, archive, data, integrity: integrity(data) }
}

// Overlay only the two new versions on the real registry. Keep older versions
// available for upgrades and preserve the current @tevm/common latest tag.
async function stage(artifacts) {
	const routes = new Map()
	const server = createServer((req, res) => {
		if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
		const route = routes.get(req.url.replace(/%2f/gi, '/'))
		if (!route) return res.writeHead(302, { location: registry + req.url }).end()
		res.setHeader('content-type', Buffer.isBuffer(route) ? 'application/octet-stream' : 'application/json')
		res.end(route)
	})
	const catalogs = await Promise.all(artifacts.map(async ({ pkg }) => (await get(pkg.name.replace('/', '%2f'))).json()))
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const url = `http://127.0.0.1:${server.address().port}`
	try {
		for (const [index, { pkg, archive, data, integrity }] of artifacts.entries()) {
			const catalog = catalogs[index]
			const path = `/${pkg.name}/-/${archive}`
			assert.equal(catalog.name, pkg.name)
			assert.ok(!catalog.versions[pkg.version], `Already published: ${pkg.name}@${pkg.version}`)
			catalog.versions[pkg.version] = { ...pkg, dist: { tarball: url + path, integrity } }
			if (pkg.name === 'tevm') {
				assert.equal(catalog['dist-tags'].latest, sources.tevm.version)
				catalog['dist-tags'].latest = pkg.version
			}
			routes.set(path, data)
			routes.set(`/${pkg.name}`, JSON.stringify(catalog))
		}
		return { server, url }
	} catch (error) {
		server.close()
		throw error
	}
}

async function verify(url, artifacts, latestViem, upgrade) {
	const cwd = join(root, upgrade ? 'upgrade' : 'clean')
	mkdirSync(cwd)
	writeFileSync(join(cwd, 'example.mjs'), example)
	writeFileSync(join(cwd, 'consumer.mts'), consumerTypes)
	async function run(command, ...args) {
		const result = await execute(command, args, { cwd, env: { ...env, npm_config_registry: url }, timeout: 240_000 })
		return result.stdout.trim()
	}
	if (upgrade) {
		// Start with the real public lockfile before exposing the staged versions.
		await execute('npm', ['install', 'tevm', 'viem'], { cwd, env, timeout: 240_000 })
		verifyVersions(versions(cwd), { tevm: sources.tevm.version })
	}
	const consumer = { cwd, run, artifacts, latestViem }
	await verifyInstall(consumer, upgrade ? 'upgrade' : 'clean')
	if (upgrade) {
		// npm can retain RC decorators next to the hoisted server even when
		// tevm itself resolves compatible copies. Prune only tevm's old tree.
		await run('npm', 'uninstall', 'tevm')
		await verifyInstall(consumer, 'server-recovery')
	}
}

async function verifyInstall({ cwd, run, artifacts, latestViem }, mode) {
	const install =
		mode === 'server-recovery' ? ['install', '--save-exact', 'tevm@1.0.0-next.150'] : ['install', 'tevm', 'viem']
	for (const command of [install, ['ci']]) {
		console.log(`${mode}: npm ${command.join(' ')}`)
		await run('npm', ...command)
		const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json')))
		assert.equal(lock.packages['node_modules/viem'].version, latestViem)
		// An upgrade may keep older copies hoisted for other importers. Check
		// the dependency selected from tevm, whether nested or hoisted.
		const fromTevm = (name) =>
			lock.packages[`node_modules/tevm/node_modules/${name}`] ?? lock.packages[`node_modules/${name}`]
		for (const { pkg, integrity } of artifacts) {
			assert.equal(fromTevm(pkg.name).integrity, integrity, pkg.name)
		}
		const expected = {
			tevm: '1.0.0-next.150',
			'@tevm/common': '1.0.0-next.150',
			'@tevm/actions': '1.0.0-next.149',
			'@tevm/memory-client': '1.0.0-next.148',
			'@tevm/errors': '1.0.0-next.148',
			'@tevm/effect': '1.0.0-next.148',
			'@ethereumjs/evm': '10.1.3',
		}
		for (const [name, version] of Object.entries(expected)) assert.equal(fromTevm(name).version, version, name)
		assert.equal(fromTevm('@ethereumjs/vm').version, '10.1.3')
		if (mode !== 'upgrade') {
			verifyVersions(versions(cwd), expected)
			for (const [path, pkg] of Object.entries(lock.packages)) {
				if (path.match(/node_modules\/@tevm\/[^/]+$/)) assert.doesNotMatch(pkg.version, /-rc\./, path)
			}
			const esm = "import { createServer } from 'tevm/server'; console.log(typeof createServer)"
			const cjs = "console.log(typeof require('tevm/server').createServer)"
			assert.equal(await run(process.execPath, '--input-type=module', '-e', esm), 'function')
			assert.equal(await run(process.execPath, '-e', cjs), 'function')
		}
		if (command[0] === 'install') {
			await run('tsc', '--noEmit', '--module', 'NodeNext', '--target', 'ES2022', '--strict', 'consumer.mts')
			console.log('Consumer typecheck passed')
		}
		await run(process.execPath, '-e', "require('tevm'); require('tevm/common')")
		console.log(await run(process.execPath, 'example.mjs'))
	}
}

try {
	const artifacts = await Promise.all(Object.entries(sources).map(([name, source]) => prepare(name, source)))
	const viem = (await (await get('viem/latest')).json()).version
	console.log({ node: process.version, npm: execFileSync('npm', ['-v'], { env, encoding: 'utf8' }).trim(), viem })
	const { server, url } = await stage(artifacts)
	try {
		await verify(url, artifacts, viem, false)
		await verify(url, artifacts, viem, true)
	} finally {
		server.close()
	}
	mkdirSync(output)
	for (const { archive, data, integrity } of artifacts) {
		writeFileSync(join(output, archive), data)
		console.log(archive, integrity)
	}
} finally {
	rmSync(root, { recursive: true, force: true })
}
