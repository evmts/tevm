#!/usr/bin/env node

import { runCli } from './runCli.js'

runCli(process.argv.slice(2)).then(
	(code) => {
		if (code !== undefined) process.exitCode = code
	},
	(error) => {
		console.error(error instanceof Error ? error.message : error)
		process.exitCode = 2
	},
)
