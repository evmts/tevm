#!/usr/bin/env node

try {
	await import('@tevm/cli')
} catch (error) {
	process.stderr.write(`Failed to load @tevm/cli: ${error instanceof Error ? error.message : String(error)}\n`)
	process.exitCode = 1
}
