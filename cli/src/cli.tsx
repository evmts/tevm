#!/usr/bin/env node
import { createRequire } from 'node:module'
import Pastel from 'pastel'
import { normalizeGlobalOptions } from './utils/global-options.js'
import { formatJsonFailure } from './utils/output.js'

const packageJson = createRequire(import.meta.url)('../package.json') as { version: string }

const hasJsonFlag = (argv: string[]): boolean =>
	process.env['TEVM_JSON'] === 'true' ||
	argv.some((arg) => arg === '--json' || (arg.startsWith('--json=') && arg !== '--json=false'))

let normalizedArgv: string[]
try {
	normalizedArgv = normalizeGlobalOptions(process.argv).argv
} catch (error) {
	process.exitCode = 1
	if (hasJsonFlag(process.argv)) {
		process.stdout.write(`${formatJsonFailure('cli', error)}\n`)
	} else {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
	}
	process.exit(1)
}

const app = new Pastel({
	name: 'tevm',
	version: packageJson.version,
	description: 'Tevm CLI tool',
	importMeta: import.meta,
})

await app.run(normalizedArgv)
