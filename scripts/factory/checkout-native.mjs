#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const buildOnly = process.argv.includes('--build-only')
const root = fileURLToPath(new URL('../..', import.meta.url))
const pins = JSON.parse(readFileSync(resolve(root, 'factory/native-dependencies.json'), 'utf8'))
const zevmDeps = ['voltaire', 'guillotine-mini', 'guillotine']
for (const name of [...zevmDeps, 'zevm']) {
	const revision = pins[name]
	if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error(`Invalid ${name} revision`)
	const cwd = resolve(root, '..', name)
	const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
	if (!existsSync(cwd)) {
		execFileSync('git', ['init', cwd], { stdio: 'inherit' })
		git('remote', 'add', 'origin', `https://github.com/evmts/${name}.git`)
		git('fetch', '--depth', '1', 'origin', revision)
		git('checkout', '--detach', 'FETCH_HEAD')
		// Fetch build inputs; Voltaire's optional skills submodule requires SSH credentials,
		// and Guillotine's specs submodule is test-only.
		if (name === 'voltaire')
			git(
				'submodule',
				'update',
				'--init',
				'--recursive',
				'--depth',
				'1',
				'--',
				'packages/voltaire-zig/lib/libwally-core',
				'vendor/execution-apis',
			)
		// The npm addon needs Voltaire's C libraries; these other submodules are test fixtures and references.
		else if (!buildOnly && name !== 'guillotine') git('submodule', 'update', '--init', '--recursive', '--depth', '1')
	}
	if (git('rev-parse', 'HEAD') !== revision)
		throw new Error(`${name} does not match its release pin; checkout preserved`)
	console.log(`${name} ready at ${revision}`)
}

// ZEVM 0.2.0 resolves voltaire, guillotine-mini, and guillotine from ../.deps/ inside ../zevm.
const zevmDepsDir = resolve(root, '..', 'zevm', '.deps')
mkdirSync(zevmDepsDir, { recursive: true })
for (const dep of zevmDeps) {
	const linkPath = join(zevmDepsDir, dep)
	try {
		lstatSync(linkPath)
	} catch {
		symlinkSync(join('../..', dep), linkPath)
	}
}
