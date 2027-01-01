import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { candidateRegistry } from './candidate-registry.mjs'
import { knownDiagnostics, verifyVersions, versions } from './consumer-versions.mjs'
import { checkDeployoor, deployoorFailure, deployoorManifest } from './deployoor-consumer.mjs'
import { compatibilityManifest, repairFacadeTypes, useLegacyChains } from './npm-1x.mjs'

function fixture(t) {
	const dir = mkdtempSync(join(tmpdir(), 'registry-test-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	return dir
}

function manifest(dir, name, version, dependencies, peerDependencies) {
	mkdirSync(dir, { recursive: true })
	writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, dependencies, peerDependencies }))
}

test('a nested incompatible sibling fails even if a matching copy is hoisted', (t) => {
	const root = fixture(t)
	const consumer = join(root, 'node_modules/tevm')
	const actions = join(consumer, 'node_modules/@tevm/actions')
	manifest(consumer, 'tevm', '2.0.0', { '@tevm/actions': '*', '@tevm/errors': '*' })
	manifest(actions, '@tevm/actions', '2.0.0', { '@tevm/errors': '*' })
	manifest(join(root, 'node_modules/@tevm/errors'), '@tevm/errors', '2.0.0')
	const expected = { tevm: '2.0.0', '@tevm/errors': '2.0.0' }
	verifyVersions(versions(root), expected)
	manifest(join(actions, 'node_modules/@tevm/errors'), '@tevm/errors', '1.0.0-next.148')
	assert.throws(() => verifyVersions(versions(root), expected), /@tevm\/errors.*1\.0\.0-next\.148/)
})

test('follows pnpm symlinks, detects missing engine and terminates on cycles', (t) => {
	const root = fixture(t)
	const pkg = join(root, 'store/node_modules/tevm')
	manifest(pkg, 'tevm', '2.0.0', { '@tevm/actions': '*' })
	manifest(join(root, 'store/node_modules/@tevm/actions'), '@tevm/actions', '2.0.0', { '@tevm/actions': '*' })
	mkdirSync(join(root, 'node_modules'))
	symlinkSync(pkg, join(root, 'node_modules/tevm'), 'dir')
	const actual = versions(root)
	verifyVersions(actual, { '@tevm/actions': '2.0.0' })
	assert.throws(() => verifyVersions(actual, { '@evmts/zevm': '0.2.0' }), /found nothing/)
})

test('candidate registry serves scoped packages and never supplies a local engine', async (t) => {
	const root = fixture(t)
	for (const name of ['tevm', '@tevm/actions', '@tevm/node', '@evmts/zevm']) {
		manifest(join(root, 'package'), name, '2.0.0', { '@tevm/actions': '^2.0.0' })
		if (name === '@tevm/node') {
			writeFileSync(
				join(root, 'package/package.json'),
				JSON.stringify({
					name,
					version: '2.0.0',
					optionalDependencies: { '@evmts/zevm': '0.3.0' },
				}),
			)
		}
		execFileSync('tar', ['-czf', `${name.replace('/', '-')}.tgz`, 'package'], { cwd: root })
	}
	const registry = await candidateRegistry(root)
	t.after(registry.close)
	assert.equal(registry.expected['@evmts/zevm'], '0.3.0')
	const response = await fetch(`${registry.url}/@tevm%2factions`)
	const pkg = await response.json()
	const { dist } = pkg.versions['2.0.0']
	assert.match(dist.integrity, /^sha512-/)
	assert.equal(registry.integrities['@tevm/actions'], dist.integrity)
	assert.match(registry.integrities.tevm, /^sha512-/)
	assert.equal(registry.integrities['@evmts/zevm'], undefined)
	assert.equal((await fetch(dist.tarball)).status, 200)
	rmSync(join(root, '@tevm-actions.tgz'))
	await assert.rejects(fetch(dist.tarball, { signal: AbortSignal.timeout(5000) }), /fetch failed/)
	assert.equal((await fetch(`${registry.url}/@tevm%2factions`)).status, 200)
	assert.equal((await fetch(`${registry.url}/@evmts%2fzevm`)).status, 404)
	assert.equal((await fetch(`${registry.url}/@tevm%2fmissing`)).status, 404)
})

test('a known builtin must not hide a new browser diagnostic', () => {
	const row = { kind: 'voltaire', stage: 'bundle', resolved: { '@tevm/voltaire': ['0.7.0'] } }
	const known = ['Could not resolve "path"', 'Could not resolve "url"', 'Could not resolve "fs/promises"']
	assert.equal(knownDiagnostics({ ...row, diagnostics: known }), true)
	assert.equal(knownDiagnostics({ ...row, diagnostics: [...known, 'Could not resolve "new-package"'] }), false)
	assert.equal(knownDiagnostics({ ...row, diagnostics: [] }), false)
	assert.equal(knownDiagnostics({ ...row, stage: 'install', diagnostics: known }), false)
	assert.equal(knownDiagnostics({ ...row, resolved: { '@tevm/voltaire': ['0.8.0'] }, diagnostics: known }), false)
})

test('only recognized import errors on the affected tag are warnings', () => {
	const row = { kind: 'latest', stage: 'example', resolved: { tevm: ['1.0.0-next.149'] } }
	const syntax = "SyntaxError: The requested module 'viem/chains' does not provide an export named 'ekta'"
	assert.equal(knownDiagnostics({ ...row, diagnostics: [syntax] }), true)
	assert.equal(knownDiagnostics({ ...row, diagnostics: [syntax, 'TypeError: new failure'] }), false)
	assert.equal(knownDiagnostics({ ...row, kind: 'legacy', diagnostics: [syntax] }), false)
	assert.equal(knownDiagnostics({ ...row, kind: 'quickstart', diagnostics: [syntax] }), false)
})

test('the daily monitor includes one npm quickstart row and preserves the other probes', (t) => {
	const root = fixture(t)
	const cli = fileURLToPath(new URL('./registry-consumers.mjs', import.meta.url))
	const { status } = spawnSync(process.execPath, [cli, 'monitor'], {
		cwd: root,
		env: { PATH: root, TMPDIR: root },
	})
	assert.equal(status, 1)
	const rows = JSON.parse(readFileSync(join(root, 'registry-consumers.json'), 'utf8'))
	assert.equal(rows.length, 11)
	const quickstart = rows.filter((row) => row.kind === 'quickstart')
	assert.equal(quickstart.length, 1)
	assert.equal(quickstart[0].manager, 'npm')
	assert.equal(quickstart[0].stage, 'setup')
	assert.match(quickstart[0].failure, /ENOENT/)
	assert.deepEqual(readdirSync(root), ['registry-consumers.json'])
})

test('a peer-only viem incompatible with the root copy is visible to verification', (t) => {
	const root = fixture(t)
	const tevm = join(root, 'node_modules/tevm')
	const actions = join(tevm, 'node_modules/@tevm/actions')
	manifest(tevm, 'tevm', '2.0.0', { '@tevm/actions': '*' })
	manifest(actions, '@tevm/actions', '2.0.0', {}, { viem: '^1.0.0' })
	manifest(join(root, 'node_modules/viem'), 'viem', '2.58.15')
	manifest(join(tevm, 'node_modules/viem'), 'viem', '1.21.4')
	assert.throws(() => verifyVersions(versions(root), { viem: '2.58.15' }), /viem.*1\.21\.4/)
})

test('a report write failure cleans each install and lets all remaining managers run', (t) => {
	const root = fixture(t)
	mkdirSync(join(root, 'registry-consumers.json'))
	// An empty executable search path stops before the network install.
	const cli = fileURLToPath(new URL('./registry-consumers.mjs', import.meta.url))
	const { stdout, stderr, status } = spawnSync(process.execPath, [cli, 'legacy'], {
		cwd: root,
		env: { PATH: root, TMPDIR: root },
		encoding: 'utf8',
	})
	assert.equal(status, 1)
	assert.match(stderr, /Failed to write registry-consumers\.json/)
	assert.deepEqual(
		stdout
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line).manager),
		['npm', 'pnpm', 'yarn'],
	)
	assert.deepEqual(readdirSync(root), ['registry-consumers.json'])
})

test('candidate registry refuses an unpinned native dependency before serving archives', async (t) => {
	const root = fixture(t)
	manifest(join(root, 'package'), 'tevm', '2.0.0', { '@tevm/node': '^2.0.0' })
	execFileSync('tar', ['-czf', 'tevm.tgz', 'package'], { cwd: root })
	for (const pin of [undefined, 'workspace:*', '^0.2.0', 'latest']) {
		writeFileSync(
			join(root, 'package/package.json'),
			JSON.stringify({
				name: '@tevm/node',
				version: '2.0.0',
				optionalDependencies: { '@evmts/zevm': pin },
			}),
		)
		execFileSync('tar', ['-czf', 'node.tgz', 'package'], { cwd: root })
		await assert.rejects(candidateRegistry(root), /exact @evmts\/zevm version/)
	}
})

test('Deployoor controls hold both peers fixed and change only the intended release or VM', () => {
	for (const manager of ['npm', 'pnpm', 'yarn']) {
		const before = deployoorManifest('floating', manager)
		assert.deepEqual(before, {
			private: true,
			dependencies: { '@deployoor/testing': '0.3.1', deployoor: '0.7.1', viem: '2.46.0' },
		})
		const incident = deployoorManifest('incident', manager)
		assert.deepEqual(incident.dependencies, { ...before.dependencies, viem: '2.55.18' })
		const edr = deployoorManifest('edr', manager)
		assert.deepEqual(edr.dependencies, { ...before.dependencies, '@deployoor/testing': '0.4.0' })
		const fixed = deployoorManifest('pinned', manager)
		assert.deepEqual(fixed.dependencies, before.dependencies)
		const pins = { npm: fixed.overrides, pnpm: fixed.pnpm?.overrides, yarn: fixed.resolutions }[manager]
		assert.equal(pins.viem, manager === 'npm' ? '$viem' : before.dependencies.viem)
		assert.equal(pins['@tevm/vm'], '1.0.0-next.148')
		pins['@tevm/vm'] = '1.0.0-rc.151'
		assert.deepEqual(fixed, deployoorManifest('regression', manager))
	}
	assert.throws(() => deployoorManifest('unknown', 'npm'), /--profile/)
	assert.throws(() => deployoorManifest('edr', 'unknown'), /--manager/)
})

test('follows the engines selected by Deployoor through nested installs', (t) => {
	const root = fixture(t)
	const testing = join(root, 'node_modules/@deployoor/testing')
	manifest(testing, '@deployoor/testing', '0.3.1', { tevm: '1.0.0-next.149' })
	manifest(join(testing, 'node_modules/tevm'), 'tevm', '1.0.0-next.149', { '@tevm/vm': '^1.0.0-next.148' })
	manifest(join(testing, 'node_modules/@tevm/vm'), '@tevm/vm', '1.0.0-rc.151')
	manifest(join(root, 'node_modules/@tevm/vm'), '@tevm/vm', '1.0.0-next.148')
	const observed = () => versions(root, ['@deployoor/testing'])
	assert.throws(() => verifyVersions(observed(), { '@tevm/vm': '1.0.0-next.148' }), /1\.0\.0-rc\.151/)
	manifest(testing, '@deployoor/testing', '0.4.0', { '@nomicfoundation/edr': '0.15.0' })
	manifest(join(testing, 'node_modules/@nomicfoundation/edr'), '@nomicfoundation/edr', '0.15.0')
	assert.deepEqual(observed(), { '@deployoor/testing': ['0.4.0'], '@nomicfoundation/edr': ['0.15.0'] })
})

test('retained Deployoor installs reject existing work without modifying it', (t) => {
	const work = fixture(t)
	writeFileSync(join(work, 'package.json'), '{}')
	const result = checkDeployoor({ profile: 'pinned', manager: 'npm', work })
	assert.equal(result.stage, 'setup')
	assert.match(result.failure, /empty --work directory/)
	assert.deepEqual(readdirSync(work), ['package.json'])
})

test('the daily Deployoor check records each setup failure and cleans disposable installs', (t) => {
	const root = fixture(t)
	const cli = fileURLToPath(new URL('./registry-consumers.mjs', import.meta.url))
	const { status, stdout } = spawnSync(process.execPath, [cli, 'deployoor'], {
		cwd: root,
		env: { PATH: root, TMPDIR: root },
		encoding: 'utf8',
	})
	assert.equal(status, 1)
	const rows = stdout
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line))
	assert.deepEqual(
		rows.map((row) => row.manager),
		['npm', 'pnpm', 'yarn'],
	)
	for (const row of rows) {
		assert.equal(row.profile, 'pinned')
		assert.equal(row.stage, 'setup')
		assert.match(row.failure, /ENOENT/)
		assert.equal(row.proof, undefined)
		assert.match(row.fixtureSha256, /^[0-9a-f]{64}$/)
	}
	assert.deepEqual(readdirSync(root), ['registry-consumers.json'])
})

test('Deployoor diagnostics preserve the causal export, install or transaction error', () => {
	const missing = "SyntaxError: The requested module '@ethereumjs/evm' does not provide an export named 'EOFContainer'"
	assert.equal(deployoorFailure({ stderr: `export { EVMError as EvmError }\n${missing}\n    at async ...` }), missing)
	assert.equal(
		deployoorFailure({
			stderr: 'InternalRpcError: An internal error was received.\n\nDetails: invalid block stateRoot',
		}),
		'InternalRpcError: An internal error was received. Details: invalid block stateRoot',
	)
	const yarn = '➤ YN0016: │ @evmts/zevm-freebsd-arm64@npm:0.0.0: All versions quarantined'
	assert.equal(deployoorFailure({ stdout: `➤ YN0000: Starting\n${yarn}\n➤ YN0000: Failed` }), yarn)
})

test('the CLI reference and session example use the correct block count option for mine', () => {
	const page = readFileSync(new URL('../../docs/node/src/content/docs/reference/cli.mdx', import.meta.url), 'utf8')
	assert.match(page, /^\| `tevm mine` \| .*`--block-count`/m)
	const joined = page.replace(/\\\r?\n/g, '')
	assert.doesNotMatch(joined, /tevm mine\b.*--blocks\b/)
	const examples = joined.match(/^[ \t]*npx tevm mine\b.*/gm)
	assert.ok(examples, 'Missing tevm mine example')
	for (const command of examples) {
		assert.equal(command.match(/\s--block-count\b/g)?.length, 1, command)
		const count = command.match(/\s--block-count\s+(\S+)/)?.[1]
		assert.match(count ?? '', /^[1-9]\d*$/, command)
		assert.ok(Number.isSafeInteger(Number(count)), command)
	}
})

test('MCP setup examples start the local CLI after the native setup', () => {
	const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
	const bin = JSON.parse(read('packages/mcp/package.json')).bin['tevm-mcp']
	const entry = `/packages/mcp/${bin.replace(/^\.\//, '')}`
	for (const page of [
		'packages/mcp/README.md',
		'packages/mcp/docs/README.md',
		'packages/mcp/docs/_media/SKILL.md',
		'packages/mcp/SKILL.md',
		'docs/node/src/content/docs/guides/mcp-server.mdx',
	]) {
		const text = read(page)
		const setup = text.indexOf('native-engine-migration.md#native-development')
		assert.ok(setup >= 0 && setup < text.indexOf('pnpm --filter @tevm/mcp build'), page)
		assert.ok(text.includes(entry), page)
		assert.doesNotMatch(text, /npx\s+(?:-y\s+)?@tevm\/mcp|['"]-y['"],\s*['"]@tevm\/mcp/, page)
		if (page.endsWith('.md')) {
			for (const client of ['claude', 'codex']) {
				assert.ok(text.includes(`${client} mcp add tevm -- node "/absolute/path/to/tevm${entry}"`), page)
			}
		}
		if (page.endsWith('SKILL.md')) continue
		assert.match(text, /command = "node"\nargs = \["\/[^"]+\/packages\/mcp\/dist\/cli\.js"\]/, page)
		let count = 0
		for (const block of text.matchAll(/^```json[^\n]*\n([\s\S]*?)^```/gm)) {
			if (!block[1].includes(entry)) continue
			const config = JSON.parse(block[1])
			const server = config.mcpServers?.tevm ?? config
			count++
			assert.equal(server.command, 'node', page)
			assert.equal(server.args.length, 1, page)
			assert.ok(server.args[0].startsWith('/') && server.args[0].endsWith(entry), page)
		}
		assert.ok(count >= 2, page)
	}
})

test('the 1.x facade selects matching siblings and preserves the application viem peer', () => {
	const base = {
		name: 'tevm',
		version: '1.0.0-next.149',
		dependencies: {
			'@tevm/actions': '^1.0.0-next.149',
			'@tevm/common': '^1.0.0-next.148',
			'@tevm/memory-client': '^1.0.0-next.148',
			glob: '^11.0.3',
		},
		peerDependencies: { viem: '^2.37.9' },
	}
	const pkg = compatibilityManifest(base)
	assert.equal(pkg.version, '1.0.0-next.150')
	assert.equal(pkg.dependencies['@tevm/actions'], '1.0.0-next.149')
	assert.equal(pkg.dependencies['@tevm/memory-client'], '1.0.0-next.148')
	assert.equal(pkg.dependencies['@tevm/common'], pkg.version)
	assert.equal(pkg.dependencies['@tevm/effect'], '1.0.0-next.148')
	assert.equal(pkg.peerDependencies['@ethereumjs/evm'], '10.1.3')
	assert.equal(pkg.dependencies['@ethereumjs/evm'], undefined)
	assert.equal(pkg.dependencies['@ethereumjs/vm'], '10.1.3')
	assert.equal(pkg.dependencies['@types/debug'], '4.1.13')
	assert.equal(pkg.dependencies.glob, '^11.0.3')
	assert.equal(pkg.dependencies.viem, undefined)
	assert.equal(pkg.peerDependencies.viem, base.peerDependencies.viem)
	assert.throws(() => compatibilityManifest({ ...base, version: '2.0.0' }))
	assert.throws(() => compatibilityManifest({ ...base, dependencies: { '@tevm/actions': '^1.0.0-rc.153' } }))
})

test('the 1.x presets use the legacy catalog while types keep the app viem peer', () => {
	const pkg = compatibilityManifest({
		name: '@tevm/common',
		version: '1.0.0-next.148',
		dependencies: { '@tevm/errors': '^1.0.0-next.148' },
		peerDependencies: { viem: '^2.37.9' },
	})
	assert.equal(pkg.version, '1.0.0-next.150')
	assert.equal(pkg.dependencies['viem-legacy-chains'], 'npm:viem@2.46.0')
	assert.equal(pkg.dependencies.viem, undefined)
	assert.equal(pkg.dependencies['@tevm/errors'], '1.0.0-next.148')
	assert.equal(pkg.peerDependencies.viem, '^2.37.9')
	assert.equal(
		useLegacyChains("import { ekta } from 'viem/chains'"),
		"import { ekta } from 'viem-legacy-chains/chains'",
	)
	assert.equal(
		useLegacyChains("require('viem'); require('viem/chains')"),
		"require('viem'); require('viem-legacy-chains/chains')",
	)
	assert.throws(() => useLegacyChains("require('viem')"))
	assert.throws(() => useLegacyChains("require('viem/chains'); require('viem/chains')"))
})

test('the registry job sets up Node before installing pnpm without probing its cache', () => {
	const workflow = readFileSync(new URL('../../.github/workflows/registry-consumers.yml', import.meta.url), 'utf8')
	const setup = workflow.split('uses: actions/setup-node@')[1]?.split('\n      - ')[0]
	assert.match(setup, /package-manager-cache: "?false"?/)
})

test('the 1.x facade exposes the JSON-RPC types from actions and omits nonexistent exports', () => {
	const before = `export { ScriptParams, ScriptResult, TevmScriptError, CallParams } from '@tevm/actions';
export { TevmJsonRpcRequest } from '@tevm/procedures';
export { CreateScript, DeployArgs, Contract } from '@tevm/contract';`
	const after = `export { CallParams } from '@tevm/actions';
export { TevmJsonRpcRequest } from '@tevm/actions';
export { Contract } from '@tevm/contract';`
	assert.equal(repairFacadeTypes(before), after)
	assert.throws(() => repairFacadeTypes(after))
})
