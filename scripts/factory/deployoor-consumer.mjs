import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { verifyVersions, versions } from './consumer-versions.mjs'

const lockfiles = new Map([
	['npm', 'package-lock.json'],
	['pnpm', 'pnpm-lock.yaml'],
	['yarn', 'yarn.lock'],
])
const incident = '2026-08-18T11:44:21Z' // raycashxyz/deployoor#47 opened
const fixture = readFileSync(new URL('./deployoor-fixture.cjs', import.meta.url))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

// The releases immediately before and after raycashxyz/deployoor#47.
// The incident uses the viem version then on latest. The controlled
// comparison uses the same peer pins as Deployoor's workspace.
export function deployoorManifest(profile, manager) {
	assert.ok(lockfiles.has(manager), 'Expected --manager npm, pnpm or yarn')
	assert.ok(
		['incident', 'floating', 'pinned', 'regression', 'edr'].includes(profile),
		'Expected --profile incident, floating, pinned, regression or edr',
	)
	const dependencies = {
		'@deployoor/testing': profile === 'edr' ? '0.4.0' : '0.3.1',
		deployoor: '0.7.1',
		viem: profile === 'incident' ? '2.55.18' : '2.46.0',
	}
	const manifest = { private: true, dependencies }
	if (profile !== 'pinned' && profile !== 'regression') return manifest
	const pins = {
		viem: dependencies.viem,
		'@ethereumjs/evm': '10.1.3',
		'@tevm/actions': '1.0.0-next.149',
		'@tevm/block': '1.0.0-next.148',
		'@tevm/blockchain': '1.0.0-next.148',
		'@tevm/receipt-manager': '1.0.0-next.148',
		// Model the specific drift. Removing the pin can reselect next on pnpm.
		'@tevm/vm': profile === 'pinned' ? '1.0.0-next.148' : '1.0.0-rc.151',
	}
	if (manager === 'npm') manifest.overrides = { ...pins, viem: '$viem' }
	if (manager === 'pnpm') manifest.pnpm = { overrides: pins }
	if (manager === 'yarn') manifest.resolutions = pins
	return manifest
}

function verifyInstall(cwd, manifest, profile, found) {
	// Floating installs may legitimately include multiple viem versions.
	// Check the application's direct copy separately from its transitives.
	for (const [name, expected] of Object.entries(manifest.dependencies)) {
		const pkg = JSON.parse(readFileSync(join(cwd, 'node_modules', name, 'package.json')))
		assert.equal(pkg.name, name)
		assert.equal(pkg.version, expected, `Wrong direct version of ${name}`)
	}
	const pins = manifest.overrides ?? manifest.pnpm?.overrides ?? manifest.resolutions
	const engine = profile === 'edr' ? { '@nomicfoundation/edr': '0.15.0' } : { tevm: '1.0.0-next.149' }
	verifyVersions(found, engine)
	if (pins) verifyVersions(found, { ...pins, viem: manifest.dependencies.viem })
}

function measure(result, field, action) {
	const started = performance.now()
	try {
		return action()
	} finally {
		result[field] = Math.round(performance.now() - started)
	}
}

function runFixture(result, run) {
	result.stage = 'import'
	measure(result, 'importMs', () => {
		result.entry = 'require'
		run(process.execPath, ['-e', "require('@deployoor/testing')"])
		result.entry = 'import'
		run(process.execPath, ['--input-type=module', '-e', "await import('@deployoor/testing')"])
		delete result.entry
	})
	result.stage = 'transaction'
	const output = measure(result, 'runMs', () => run(process.execPath, ['fixture.cjs']))
	const proof = JSON.parse(output)
	assert.match(proof.txHash, /^0x[0-9a-f]{64}$/i)
	assert.deepEqual(proof, {
		txHash: proof.txHash,
		status: 'success',
		balance: '1000000000000000000',
		answer: '42',
		reverted: true,
		balanceAfterRevert: '1000000000000000000',
	})
	result.proof = proof
	result.stage = 'passed'
}

// Node prints the source before the diagnostic. Imported names like
// "EVMError as ..." can otherwise obscure the actual missing export.
export function deployoorFailure(error) {
	const lines = [error.stderr, error.stdout, error.message].filter(Boolean).join('\n').split('\n')
	const first = lines.find((line) => /^(?:\w*Error(?: \[\w+\])?:|npm error)|ERR_PNPM_|YN(?!0000)\d{4}:/.test(line))
	const details = lines.find((line) => line.startsWith('Details:'))
	return (first ? [first, details].filter(Boolean).join(' ') : lines.filter(Boolean).slice(-6).join('\n')).slice(0, 800)
}

export function checkDeployoor({ profile, manager, work }) {
	const manifest = deployoorManifest(profile, manager)
	const cwd = work ? resolve(work) : mkdtempSync(join(tmpdir(), 'tevm-deployoor-'))
	const result = { profile, manager, node: process.version, stage: 'setup', fixtureSha256: sha256(fixture) }
	const env = {
		PATH: process.env.PATH,
		HOME: cwd,
		YARN_NODE_LINKER: 'node-modules',
		YARN_ENABLE_SCRIPTS: 'false',
		YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
	}
	const run = (command, args) =>
		execFileSync(command, args, {
			cwd,
			env,
			timeout: 240_000,
			maxBuffer: 8 * 1024 * 1024,
			encoding: 'utf8',
			stdio: 'pipe',
		}).trim()
	try {
		mkdirSync(cwd, { recursive: true })
		assert.equal(readdirSync(cwd).length, 0, 'Use an empty --work directory outside the checkout')
		writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest, null, 2))
		writeFileSync(join(cwd, 'fixture.cjs'), fixture)
		result.managerVersion = run(manager, ['--version'])
		result.stage = 'install'
		const args = ['install']
		if (manager !== 'yarn') args.push('--ignore-scripts')
		if (manager === 'npm') args.push('--no-audit', '--no-fund')
		if (profile === 'incident') {
			result.cutoff = incident
			const minutes = Math.ceil((Date.now() - Date.parse(incident)) / 60_000)
			if (manager === 'npm') args.push(`--before=${incident}`)
			if (manager === 'pnpm') writeFileSync(join(cwd, 'pnpm-workspace.yaml'), `minimumReleaseAge: ${minutes}\n`)
			if (manager === 'yarn') env.YARN_NPM_MINIMAL_AGE_GATE = String(minutes)
		}
		measure(result, 'installMs', () => run(manager, args))
		result.lockSha256 = sha256(readFileSync(join(cwd, lockfiles.get(manager))))
		result.stage = 'versions'
		result.resolved = versions(cwd, Object.keys(manifest.dependencies))
		verifyInstall(cwd, manifest, profile, result.resolved)
		runFixture(result, run)
	} catch (error) {
		result.failure = deployoorFailure(error)
	} finally {
		if (!work) rmSync(cwd, { recursive: true, force: true })
	}
	return result
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: { profile: { type: 'string' }, manager: { type: 'string', default: 'npm' }, work: { type: 'string' } },
	})
	const result = checkDeployoor(values)
	console.log(JSON.stringify(result))
	if (result.stage !== 'passed') process.exitCode = 1
}
