#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs'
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
	const verify = (directory) => {
		const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
		if (head !== revision) throw new Error(`${name} does not match its release pin; checkout preserved`)
	}
	if (lstatSync(cwd, { throwIfNoEntry: false })) {
		verify(cwd)
	} else {
		// Publish only complete checkouts. An interrupted fetch leaves the sibling name available for a retry.
		const staging = mkdtempSync(`${cwd}.tmp-`)
		try {
			const git = (...args) => execFileSync('git', args, { cwd: staging, encoding: 'utf8' }).trim()
			git('init')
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
			verify(staging)
			if (lstatSync(cwd, { throwIfNoEntry: false })) throw new Error(`${name} appeared during checkout; retry`)
			renameSync(staging, cwd)
		} finally {
			rmSync(staging, { recursive: true, force: true })
		}
	}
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
