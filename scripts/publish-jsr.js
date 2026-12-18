#!/usr/bin/env node

/**
 * This script publishes the Tevm package to JSR (jsr.io)
 * It's designed to be used in the GitHub Actions workflow
 * and locally for testing with the --dry-run flag.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { syncJsr } from './prepare-changeset-publish.mjs'

const JSR_CLI_VERSION = '0.16.1'
const __dirname = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(__dirname, '..')

// Parse command line arguments
const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')

/**
 * Runs a command safely without shell interpolation.
 * @param {string} bin - Executable to run
 * @param {string[]} cmdArgs - Arguments
 * @param {import('node:child_process').ExecFileSyncOptions} [options]
 */
function runCommand(bin, cmdArgs, options = {}) {
	console.log(`> ${bin} ${cmdArgs.join(' ')}`)
	return execFileSync(bin, cmdArgs, {
		encoding: 'utf8',
		stdio: 'inherit',
		...options,
	})
}

/**
 * Publishes the package to JSR while respecting .changeset/.publish-hold.
 */
async function publishToJSR() {
	const publishHoldPath = resolve(rootDir, '.changeset/.publish-hold')
	if (existsSync(publishHoldPath)) {
		console.error('JSR publication is on hold:')
		console.error(readFileSync(publishHoldPath, 'utf8').trim())
		process.exit(1)
	}

	console.log('Publishing to JSR...')

	syncJsr(rootDir)

	const tevmDir = resolve(rootDir, 'tevm')
	console.log('Publishing directory:', tevmDir)

	// Publish to JSR using pinned jsr CLI via pnpm dlx (no global npm mutation)
	try {
		const publishArgs = [
			'dlx',
			`jsr@${JSR_CLI_VERSION}`,
			'publish',
			...(isDryRun ? ['--dry-run'] : []),
			'--allow-slow-types',
		]
		runCommand('pnpm', publishArgs, { cwd: tevmDir })
		console.log('JSR publish completed successfully!')
	} catch (error) {
		console.error('Error publishing to JSR:', error)
		process.exit(1)
	}
}

publishToJSR().catch((error) => {
	console.error('Unhandled error:', error)
	process.exit(1)
})
