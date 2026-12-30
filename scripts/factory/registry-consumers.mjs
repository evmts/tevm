import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { verifyQuickstart } from '../verify-npm-quickstart.mjs'
import { candidateRegistry } from './candidate-registry.mjs'
import { verifyHosts } from './consumer-hosts.mjs'
import { knownDiagnostics, verifyVersions, versions } from './consumer-versions.mjs'
import { checkDeployoor } from './deployoor-consumer.mjs'

const modes = ['quickstart', 'legacy', 'latest', 'voltaire', 'deployoor']
const [mode, archives, tools] = process.argv.slice(2)
if (mode === 'candidate' ? !archives : archives || (mode && ![...modes, 'monitor'].includes(mode))) {
	throw new Error(
		'Usage: node scripts/factory/registry-consumers.mjs [quickstart | legacy | latest | voltaire | deployoor | candidate <archives> [host-tools] | monitor]',
	)
}
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
const example = readme.match(/<!-- registry-example -->\s*```js\n([\s\S]*?)\n```/)?.[1]
if (!example) throw new Error('Missing registry example in README.md')
// The workspace 2.x client renamed the 1.x manual mining option.
const candidateExample = example.replace("miningConfig: { type: 'manual' }", 'mining: { auto: false }')
assert.notEqual(candidateExample, example, 'Missing 1.x manual mining option in README.md')
const cutoff = '2025-10-07T00:00:00Z'
const tevm = '1.0.0-next.149'
const viem = '2.37.13'
const manifest = JSON.parse(
	readme.match(/## First transaction from the public registry[\s\S]*?```json\n([\s\S]*?)\n```/)?.[1] ?? 'null',
)
assert.deepEqual(
	manifest,
	{ private: true, dependencies: { tevm, viem } },
	'README install must use the tested manifest without overrides',
)
const legacy = {
	tevm,
	viem,
	'@tevm/actions': tevm,
	'@tevm/common': '1.0.0-next.148',
	'@tevm/memory-client': '1.0.0-next.148',
	'@tevm/errors': '1.0.0-next.148',
	'@ethereumjs/evm': '10.0.0',
}
const browser = `import { build } from 'esbuild'
await build({
	stdin: { contents: "import * as api from '@tevm/voltaire'; console.log(api)", resolveDir: process.cwd() },
	bundle: true, platform: 'browser', write: false, logLevel: 'silent', logLimit: 0
}).catch((error) => {
	if (!error.errors?.length) throw error
	console.log(JSON.stringify(error.errors.map((entry) => entry.text)))
})
`
const registry = archives ? await candidateRegistry(resolve(archives)) : undefined
const report = []
const execute = promisify(execFile)
function record(result) {
	console.log(JSON.stringify(result))
	report.push(result)
	try {
		writeFileSync('registry-consumers.json', `${JSON.stringify(report, null, 2)}\n`)
	} catch (error) {
		console.error(`Failed to write registry-consumers.json: ${error.message}`)
		process.exitCode = 1
	}
}

async function check(kind, manager) {
	if (kind === 'deployoor') {
		const result = checkDeployoor({ profile: 'pinned', manager })
		record({ kind, ...result })
		if (result.stage !== 'passed') process.exitCode = 1
		return
	}
	const cwd = mkdtempSync(join(tmpdir(), 'tevm-registry-'))
	const result = { kind, manager, node: process.version, stage: 'setup' }
	const env = {
		PATH: process.env.PATH,
		HOME: cwd,
		YARN_NODE_LINKER: 'node-modules',
		YARN_ENABLE_SCRIPTS: 'false',
		YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
	}
	async function run(command, ...args) {
		// Release runners have Corepack but may have no global Yarn or a different default.
		if (kind === 'candidate' && (command === 'pnpm' || command === 'yarn')) {
			args.unshift(command === 'pnpm' ? 'pnpm@10.33.4' : 'yarn@4.19.0')
			command = 'corepack'
		}
		const { stdout } = await execute(command, args, { cwd, env, timeout: 240_000, maxBuffer: 8 * 1024 * 1024 })
		return stdout.trim()
	}
	try {
		result.managerVersion = await run(manager, '--version')
		if (kind === 'quickstart') {
			const guide = new URL('../../docs/node/src/content/docs/start/quickstart.mdx', import.meta.url)
			verifyQuickstart(readFileSync(guide, 'utf8'), undefined, result)
			return
		}
		let dependencies = { tevm: 'latest', viem: 'latest' }
		const args = ['install']
		if (kind === 'latest' && manager === 'npm') {
			// Exercise npm's bare install selection, retaining CI's lifecycle isolation.
			dependencies = {}
			env.npm_config_ignore_scripts = 'true'
			args.push('tevm', 'viem')
		} else {
			if (manager !== 'yarn') args.push('--ignore-scripts')
			if (manager === 'npm') args.push('--no-audit', '--no-fund')
		}
		if (kind === 'legacy') {
			dependencies = manifest.dependencies
			const minutes = Math.floor((Date.now() - Date.parse(cutoff)) / 60000)
			if (manager === 'npm') args.push(`--before=${cutoff}`)
			if (manager === 'pnpm') writeFileSync(join(cwd, 'pnpm-workspace.yaml'), `minimumReleaseAge: ${minutes}\n`)
			if (manager === 'yarn') env.YARN_NPM_MINIMAL_AGE_GATE = String(minutes)
		} else if (kind === 'candidate') {
			result.archives = registry.integrities
			dependencies = { tevm: `file:${registry.root}`, viem: '2.58.15' }
			writeFileSync(join(cwd, '.npmrc'), `@tevm:registry=${registry.url}\n`)
			writeFileSync(
				join(cwd, '.yarnrc.yml'),
				JSON.stringify({
					npmScopes: { tevm: { npmRegistryServer: registry.url } },
					unsafeHttpWhitelist: ['127.0.0.1'],
					npmPreapprovedPackages: ['@tevm/*'],
				}),
			)
		} else if (kind === 'voltaire') {
			dependencies = { '@tevm/voltaire': 'latest', esbuild: '0.28.2' }
		}
		writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, dependencies }))
		result.stage = 'install'
		await run(manager, ...args)
		result.resolved = versions(cwd)
		result.stage = 'versions'
		if (kind === 'legacy') verifyVersions(result.resolved, legacy)
		if (kind === 'candidate') {
			const expected = { ...registry.expected, viem: dependencies.viem }
			for (const name of Object.keys(result.resolved)) {
				if (name.startsWith('@tevm/')) expected[name] = expected.tevm
			}
			verifyVersions(result.resolved, expected)
		}
		result.stage = kind === 'voltaire' ? 'bundle' : 'example'
		writeFileSync(
			join(cwd, 'example.mjs'),
			kind === 'voltaire' ? browser : kind === 'candidate' ? candidateExample : example,
		)
		const output = await run(process.execPath, 'example.mjs')
		if (kind === 'voltaire' && output) {
			result.diagnostics = JSON.parse(output)
			throw new Error(result.diagnostics[0])
		}
		result.output = output
		if (kind === 'candidate') {
			result.stage = 'simulation'
			for (const name of ['consumer-native.mjs', 'consumer-simulation.mjs']) {
				copyFileSync(new URL(name, import.meta.url), join(cwd, name))
			}
			const { wasmFile, ...observation } = JSON.parse(await run(process.execPath, 'consumer-native.mjs'))
			result.simulation = observation
			const reference = report.find((entry) => entry.simulation)?.simulation
			if (reference)
				assert.deepEqual(observation, reference, 'Candidate engines or simulation results differ by manager')
			if (tools && manager === 'npm') {
				result.stage = 'workers'
				result.hosts = await verifyHosts(cwd, resolve(tools), wasmFile, observation)
			}
		}
		result.stage = 'passed'
	} catch (error) {
		const lines = (error.stderr || error.stdout || error.message).split('\n')
		result.failure = (
			lines.find((line) => /Error:|ERROR|npm error|YN\d+:.*✘/.test(line)) ?? lines.filter(Boolean).slice(-6).join('\n')
		).slice(0, 800)
		if (result.stage === 'example') result.diagnostics = lines.filter((line) => /Error:/.test(line))
		if (mode === 'monitor' && knownDiagnostics(result))
			console.warn(`::warning::${kind} ${manager} still fails. See registry-consumers.json`)
		else process.exitCode = 1
	} finally {
		try {
			record(result)
		} finally {
			rmSync(cwd, { recursive: true, force: true })
		}
	}
}

try {
	for (const kind of !mode || mode === 'monitor' ? modes : [mode]) {
		const managers = kind === 'voltaire' || kind === 'quickstart' ? ['npm'] : ['npm', 'pnpm', 'yarn']
		for (const manager of managers) await check(kind, manager)
	}
} finally {
	registry?.close()
}
