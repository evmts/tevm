import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
	options: {
		local: { type: 'boolean', default: false },
		timeout: { type: 'string', default: '90000' },
	},
})
const timeout = Number(values.timeout)
assert.ok(
	Number.isInteger(timeout) && timeout > 0 && timeout <= 2_147_483_647,
	'--timeout must be a positive integer in milliseconds (at most 2147483647)',
)

const siteDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pagesDir = join(siteDir, 'pages')
const packageDir = realpathSync(join(siteDir, 'node_modules', 'tevm'))
const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))

const workspaceDir = realpathSync(resolve(siteDir, '..', '..', 'tevm'))
assert.equal(packageDir, workspaceDir, 'Expected the workspace tevm package')
assert.equal(packageJson.name, 'tevm')

const collectPages = (directory) =>
	readdirSync(directory)
		.sort()
		.flatMap((name) => {
			const entry = join(directory, name)
			return statSync(entry).isDirectory() ? collectPages(entry) : [entry]
		})
		.filter((entry) => entry.endsWith('.mdx'))

// Executed languages run in Node against the workspace package. Illustrative
// languages are allowed in pages but never executed. Anything else is a typo.
const executedLanguages = new Set(['ts', 'typescript'])
const illustrativeLanguages = new Set(['bash', 'sh', 'shell', 'json', 'jsonc', 'solidity', 'text', 'diff', 'toml'])

// Pages with upstream RPC examples are included by default. Keep this list
// synchronized with new network-dependent guides so --local stays offline.
const networkPages = new Set([join('pages', 'guides', 'forking.mdx')])

const samples = []
let skipped = 0
const fencePattern = /^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm

for (const page of collectPages(pagesDir)) {
	const source = readFileSync(page, 'utf8')
	for (const match of source.matchAll(fencePattern)) {
		// Vocs allows meta after the language, e.g. ```ts twoslash [file.ts]
		const language = match[1].trim().split(/\s+/)[0]
		if (illustrativeLanguages.has(language)) {
			skipped += 1
			continue
		}
		assert.ok(
			executedLanguages.has(language),
			`${relative(siteDir, page)} has a fence with unknown language "${language}". Add it to executedLanguages or illustrativeLanguages.`,
		)
		samples.push({
			number: samples.length + 1,
			page: relative(siteDir, page),
			code: match[2],
		})
	}
}

assert.ok(samples.length >= 10, `Expected at least 10 documentation samples, found ${samples.length}`)

const selected = values.local ? samples.filter(({ page }) => !networkPages.has(page)) : samples
const omitted = samples.length - selected.length
assert.ok(selected.length > 0, 'Expected at least one local documentation sample')

const describeFailure = ({ error, signal, status }) => {
	if (error?.code === 'ETIMEDOUT') return `timed out after ${timeout} ms`
	if (error) return error.message
	return signal ? `terminated by ${signal}` : `exited with status ${status}`
}

let failed = 0
for (const sample of selected) {
	// Node strips erasable TypeScript syntax without type-checking the sample.
	const result = spawnSync(process.execPath, ['--input-type=module-typescript', '--eval', sample.code], {
		cwd: siteDir,
		encoding: 'utf8',
		timeout,
		env: {
			...process.env,
			NODE_NO_WARNINGS: '1',
		},
	})

	if (result.error || result.status !== 0) {
		failed++
		if (failed === 1) process.exitCode = result.status || 1
		process.stderr.write(`Sample ${sample.number} failed in ${sample.page}: ${describeFailure(result)}\n`)
		if (result.stdout) process.stderr.write(result.stdout)
		if (result.stderr) process.stderr.write(result.stderr)
	}
}

const details = [`${skipped} illustrative fence${skipped === 1 ? '' : 's'} skipped`]
if (omitted) details.push(`${omitted} network sample${omitted === 1 ? '' : 's'} omitted`)
if (failed) {
	process.stderr.write(`${failed} of ${selected.length} samples failed (${details.join(', ')})\n`)
} else {
	console.log(
		`Executed ${selected.length} samples against tevm@${packageJson.version} from ${packageDir} (${details.join(', ')})`,
	)
}
