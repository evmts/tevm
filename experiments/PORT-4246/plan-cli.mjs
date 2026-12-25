#!/usr/bin/env node
// usage: git diff main | node plan-cli.mjs <impact-index.json> [--json]
import { readFileSync } from 'node:fs'
import { decode, plan } from './plan.mjs'

const result = plan(decode(JSON.parse(readFileSync(process.argv[2], 'utf8'))), readFileSync(0, 'utf8'))
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2))
else {
	for (const { why, run, warn } of result.commands) console.log(`# ${why}${warn ? `\n# ${warn}` : ''}\n${run}\n`)
	for (const { name, path } of result.unwitnessed) console.log(`# no test uses ${path}#${name}`)
	for (const { path, text } of result.notes) console.log(`# ${path ? `${path}: ` : ''}${text}`)
	for (const query of result.unknown) console.log(`# not found on main: ${query}`)
}
process.exitCode = result.empty ? 2 : 0
