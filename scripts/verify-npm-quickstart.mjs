import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Only the standalone registry check belongs here. The 2.x tutorial below it
// requires a built workspace and runs separately from released-package checks.
// The offline lane must never execute arbitrary Markdown content. Review
// edits to the standalone program here alongside the guide.
const reviewedProgram = `import { createMemoryClient } from 'tevm'

const client = createMemoryClient()
console.log(await client.getBlockNumber())`
const installArgs = ['install', '--ignore-scripts', '--no-audit', '--no-fund']

function loadExample(guide) {
	const parts = guide.replaceAll('\r\n', '\n').split('\n## Standalone npm example\n')
	assert.equal(parts.length, 2, 'Expected one standalone npm example')
	const section = parts[1].split('\n## ')[0]
	const blocks = Array.from(section.matchAll(/^\x60{3}([^\n]*)\n([\s\S]*?)\n\x60{3}$/gm))
	assert.deepEqual(
		blocks.map(([, title]) => title),
		['json title="package.json"', 'js title="npm-start.mjs"', 'bash'],
		'Expected the manifest, code and commands',
	)
	assert.equal(blocks[2][2], `npm ${installArgs.join(' ')}\nnode npm-start.mjs`, 'Expected the checked npm commands')
	assert.equal(blocks[1][2], reviewedProgram, 'Expected reviewed program')
	const manifest = JSON.parse(blocks[0][2])
	assert.deepEqual(Object.keys(manifest.dependencies).sort(), ['tevm', 'viem'])
	for (const [name, version] of Object.entries(manifest.dependencies)) {
		assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/, `${name} needs an exact version`)
	}
	return { manifest, code: blocks[1][2] }
}

function installFromRegistry(dir, env) {
	execFileSync('npm', installArgs, { cwd: dir, env, stdio: 'inherit', timeout: 300_000 })
}

/**
 * Run the documented JS with the same npm manifest in a disposable consumer directory.
 * @param {string} guide The quickstart MDX source.
 * @param {typeof installFromRegistry} [install] Installer for the clean project.
 * @returns {{tevm: string, viem: string}} The verified versions.
 */
export function verifyQuickstart(guide, install = installFromRegistry) {
	const { manifest, code } = loadExample(guide)
	const dir = mkdtempSync(join(tmpdir(), 'tevm-npm-'))
	try {
		const env = { HOME: dir, PATH: process.env.PATH, npm_config_cache: join(dir, '.npm-cache') }
		writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
		install(dir, env)
		for (const [name, version] of Object.entries(manifest.dependencies)) {
			const path = join(dir, 'node_modules', name, 'package.json')
			const actual = JSON.parse(readFileSync(path, 'utf8'))
			assert.equal(actual.name, name)
			assert.equal(actual.version, version, `${name} version mismatch`)
		}
		writeFileSync(join(dir, 'npm-start.mjs'), code)
		const output = execFileSync(process.execPath, ['npm-start.mjs'], {
			cwd: dir,
			env,
			encoding: 'utf8',
			timeout: 30_000,
			stdio: 'pipe',
		})
		assert.equal(output.trim(), '0n', 'unexpected initial block height')
		return manifest.dependencies
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
	const url = new URL('../docs/node/src/content/docs/start/quickstart.mdx', import.meta.url)
	const { tevm, viem } = verifyQuickstart(readFileSync(url, 'utf8'))
	console.log(`Verified npm quickstart with tevm@${tevm} and viem@${viem}, initial block 0n`)
}
