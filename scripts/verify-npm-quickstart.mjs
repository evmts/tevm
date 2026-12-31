import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Only the standalone registry check belongs here. The 2.x tutorial below it
// requires a built workspace and runs separately from released-package checks.
// The offline lane must never execute arbitrary Markdown content. Review
// edits to the standalone program here alongside the guide.
const reviewedProgram = `import assert from 'node:assert/strict'
import { createMemoryClient } from 'tevm'

const client = createMemoryClient({ miningConfig: { type: 'manual' } })
const from = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266'
const to = '0x1111111111111111111111111111111111111111'
const value = 10n ** 18n

assert.equal(await client.getBlockNumber(), 0n)
await client.tevmSetAccount({ address: from, balance: 10n * value })
const { txHash } = await client.tevmCall({ from, to, value, addToMempool: true })
await client.tevmMine({ blocks: 1 })
const receipt = await client.getTransactionReceipt({ hash: txHash })
assert.equal(receipt.status, 'success')
assert.equal(receipt.blockNumber, 1n)
assert.equal(await client.getBalance({ address: to }), value)
console.log('Transferred 1 ETH in block 1')`
const pins = {
	tevm: '1.0.0-next.149',
	viem: '2.46.0',
	'@tevm/actions': '1.0.0-next.149',
	'@ethereumjs/evm': '10.1.3',
	'@tevm/memory-client': '1.0.0-next.148',
}
const installArgs = [
	'install',
	'--save-exact',
	'--ignore-scripts',
	'--no-audit',
	'--no-fund',
	...Object.entries(pins).map(([name, version]) => `${name}@${version}`),
]

const replayArgs = ['ci', '--ignore-scripts']

function loadExample(guide) {
	const parts = guide.replaceAll('\r\n', '\n').split('\n## Standalone npm example\n')
	assert.equal(parts.length, 2, 'Expected one standalone npm example')
	const section = parts[1].split('\n## ')[0]
	assert.ok(section.includes(`\`npm ${replayArgs.join(' ')}\``), 'Expected the checked replay command')
	const blocks = Array.from(section.matchAll(/^\x60{3}([^\n]*)\n([\s\S]*?)\n\x60{3}$/gm))
	assert.deepEqual(
		blocks.map(([, title]) => title),
		['bash', 'js title="npm-start.mjs"', 'bash'],
		'Expected the install command, code and run command',
	)
	assert.equal(blocks[0][2], `npm ${installArgs.join(' ')}`, 'Expected the checked npm command')
	assert.equal(blocks[1][2], reviewedProgram, 'Expected reviewed program')
	assert.equal(blocks[2][2], 'node npm-start.mjs', 'Expected the checked run command')
	return reviewedProgram
}

function installFromRegistry(dir, env, args) {
	execFileSync('npm', args, { cwd: dir, env, encoding: 'utf8', timeout: 300_000 })
}

function verifyTransfer(dir, env, code, result, replay) {
	result.stage = replay ? 'replay-versions' : 'versions'
	const resolved = {}
	result[replay ? 'replayResolved' : 'resolved'] = resolved
	for (const [name, version] of Object.entries(pins)) {
		const path = join(dir, 'node_modules', name, 'package.json')
		const actual = JSON.parse(readFileSync(path, 'utf8'))
		resolved[name] = [actual.version]
		assert.equal(actual.name, name)
		assert.equal(actual.version, version, `${name} version mismatch`)
	}
	result.stage = replay ? 'replay-example' : 'example'
	writeFileSync(join(dir, 'npm-start.mjs'), code)
	const output = execFileSync(process.execPath, ['npm-start.mjs'], {
		cwd: dir,
		env,
		encoding: 'utf8',
		timeout: 30_000,
		stdio: 'pipe',
	})
	assert.equal(output.trim(), 'Transferred 1 ETH in block 1', 'unexpected transfer result')
	return output.trim()
}

/**
 * Run the reviewed example after the documented install and a clean lockfile replay.
 * @param {string} guide The quickstart MDX source.
 * @param {typeof installFromRegistry} [install] Installer for each clean project.
 * @param {object} [result] Progress and evidence for the registry monitor.
 * @returns {typeof pins} The verified versions.
 */
export function verifyQuickstart(guide, install = installFromRegistry, result = {}) {
	const code = loadExample(guide)
	const root = mkdtempSync(join(tmpdir(), 'tevm-npm-'))
	const dir = join(root, 'consumer')
	const replay = join(root, 'replay')
	const lockHash = (path) => createHash('sha256').update(readFileSync(join(path, 'package-lock.json'))).digest('hex')
	try {
		const env = {
			HOME: root,
			PATH: process.env.PATH,
			npm_config_cache: join(root, '.npm-cache'),
			npm_config_audit: 'false',
			npm_config_fund: 'false',
		}
		mkdirSync(dir)
		writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true }))
		result.stage = 'install'
		install(dir, env, installArgs)
		result.lockSha256 = lockHash(dir)
		assert.deepEqual(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies, pins)
		mkdirSync(replay)
		for (const file of ['package.json', 'package-lock.json']) copyFileSync(join(dir, file), join(replay, file))
		result.output = verifyTransfer(dir, env, code, result, false)
		rmSync(dir, { recursive: true, force: true })
		result.stage = 'replay-install'
		install(replay, env, replayArgs)
		assert.equal(lockHash(replay), result.lockSha256, 'npm ci changed the lockfile')
		result.replayOutput = verifyTransfer(replay, env, code, result, true)
		result.stage = 'passed'
		return pins
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
	const url = new URL('../docs/node/src/content/docs/start/quickstart.mdx', import.meta.url)
	const { tevm, viem } = verifyQuickstart(readFileSync(url, 'utf8'))
	console.log(`Verified tevm@${tevm} and viem@${viem}, 1 ETH transferred in block 1 after install and replay`)
}
