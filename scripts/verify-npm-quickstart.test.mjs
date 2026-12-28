import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { verifyQuickstart } from './verify-npm-quickstart.mjs'

const guide = readFileSync(new URL('../docs/node/src/content/docs/start/quickstart.mdx', import.meta.url), 'utf8')

const pins = {
	tevm: '1.0.0-next.149',
	viem: '2.46.0',
	'@tevm/actions': '1.0.0-next.149',
	'@ethereumjs/evm': '10.1.3',
	'@tevm/memory-client': '1.0.0-next.148',
}

const fixture = `export const createMemoryClient = () => ({
	getBlockNumber: async () => 0n,
	tevmSetAccount: async () => {},
	tevmCall: async () => ({ txHash: '0x01' }),
	tevmMine: async () => {},
	getTransactionReceipt: async () => ({ status: 'success', blockNumber: 1n }),
	getBalance: async () => 10n ** 18n,
})`

// Offline fixtures exercise Node's actual module loader. The networked check
// installs published packages instead and is run explicitly in a clean sandbox.
function installFixtures(dir) {
	for (const [name, version] of Object.entries(pins)) {
		const path = join(dir, 'node_modules', name)
		mkdirSync(path, { recursive: true })
		writeFileSync(join(path, 'package.json'), JSON.stringify({ name, version, exports: './index.mjs' }))
		writeFileSync(join(path, 'index.mjs'), fixture)
	}
}

test('run the npm example in an empty directory and remove its installation', () => {
	let project
	const result = verifyQuickstart(guide, (dir) => {
		project = dir
		assert.equal(existsSync(join(dir, 'node_modules')), false)
		assert.deepEqual(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')), { private: true })
		installFixtures(dir)
	})
	assert.deepEqual(result, pins)
	assert.equal(existsSync(project), false)
})

test('a clean install failure stops the check and removes the temporary project', () => {
	let project
	assert.throws(
		() =>
			verifyQuickstart(guide, (dir) => {
				project = dir
				throw new Error('registry unavailable')
			}),
		/registry unavailable/,
	)
	assert.equal(existsSync(project), false)
})

test('rejects an unpinned dependency, missing example or changed install instructions before installing', () => {
	for (const text of [
		guide.replace('1.0.0-next.149', 'latest'),
		guide.replace('2.46.0', '^2.46.0'),
		guide + guide,
		guide.replace('js title="npm-start.mjs"', 'js'),
		guide.replace(' --ignore-scripts --no-audit', ' --no-audit'),
		guide.replace(' --save-exact', ''),
		guide.replace(' @tevm/memory-client@1.0.0-next.148', ''),
		guide.replace('10.1.3', '10.2.0'),
	]) {
		assert.notEqual(text, guide)
		assert.throws(() => verifyQuickstart(text, () => assert.fail('unexpected install')), /Expected/)
	}
})

test('rejects a different installed version even when the code runs', () => {
	for (const name of Object.keys(pins)) {
		assert.throws(
			() =>
				verifyQuickstart(guide, (dir) => {
					installFixtures(dir)
					writeFileSync(join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '0.0.0' }))
				}),
			new RegExp(`${name} version`),
		)
	}
})

test('a missing export, changed behavior or invalid JavaScript fails even after an install', () => {
	for (const source of [
		'export const wrong = true',
		fixture.replace('0n,', '42n,'),
		fixture.replace('tevmMine: async () => {}', 'tevmMine: async () => { throw Error("invalid block stateRoot") }'),
		fixture.replace("'success'", "'reverted'"),
		fixture.replace('blockNumber: 1n', 'blockNumber: 0n'),
		fixture.replace('10n ** 18n', '0n'),
		'bad code!',
	]) {
		let project
		assert.throws(
			() =>
				verifyQuickstart(guide, (dir) => {
					project = dir
					installFixtures(dir)
					writeFileSync(join(dir, 'node_modules', 'tevm', 'index.mjs'), source)
				}),
			/npm-start\.mjs|transfer result/,
		)
		assert.equal(existsSync(project), false)
	}
})

test('rejects unreviewed code before installation and ignores the workspace-only examples', () => {
	const broken = guide.replace("from 'tevm'", "from 'tevm-missing'")
	assert.throws(() => verifyQuickstart(broken, () => assert.fail('unexpected install')), /Expected reviewed program/)
	const workspace = `${guide}\n## Workspace example\n\`\`\`js\nbad code!\n\`\`\``
	verifyQuickstart(workspace, installFixtures)
})

test('the direct command fails on an invalid example without touching the registry', () => {
	const dir = mkdtempSync(join(tmpdir(), 'check-tevm-entry-'))
	try {
		const script = join(dir, 'scripts', 'check.mjs')
		const docs = join(dir, 'docs/node/src/content/docs/start')
		mkdirSync(join(dir, 'scripts'))
		mkdirSync(docs, { recursive: true })
		writeFileSync(script, readFileSync(new URL('./verify-npm-quickstart.mjs', import.meta.url)))
		writeFileSync(join(docs, 'quickstart.mdx'), '# Missing example')
		const child = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', timeout: 5000 })
		assert.equal(child.status, 1)
		assert.match(child.stderr, /Expected one standalone npm example/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

const floatingInstall =
	/\b(?:npm|pnpm|yarn|bun)[ \t]+(?:i|install|add)\b[^\n`;&|]*[ \t]['"]?tevm(?:@(?!\d+\.\d+\.\d+(?:-[\w.-]+)?['"]?(?:[\s`;&|]|$))[^\s`;&|'"]*)?['"]?(?=[\s`;&|]|$)/

test('rejects bare tevm installs without flagging external plugins', () => {
	for (const command of ['npm install tevm viem', 'pnpm add -D tevm', 'yarn add viem tevm', 'bun add "tevm"']) {
		assert.match(command, floatingInstall)
	}
	assert.doesNotMatch('pnpm add -D vite @tevm/vite-plugin@rc @tevm/ts-plugin@rc', floatingInstall)
})

test('rejects floating tags and ranges while permitting exact pins', () => {
	for (const command of ['npm i tevm@latest', 'pnpm add -D tevm@next', 'yarn add tevm@rc', 'bun add "tevm@^1.0.0"']) {
		assert.match(command, floatingInstall)
	}
	assert.doesNotMatch('npm i tevm@1.0.0-next.149 viem', floatingInstall)
	assert.doesNotMatch('pnpm add "tevm@2.0.0"', floatingInstall)
})

test('the README uses the exact standalone npm command', () => {
	const command = guide.split(/\r?\n/).find((line) => line.startsWith('npm install '))
	assert.ok(command)
	const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
	assert.ok(readme.split(/\r?\n/).includes(command))
})

test('onboarding pages direct npm users to the pinned example', () => {
	const root = new URL('../', import.meta.url)
	const start = 'docs/node/src/content/docs/start/'
	const pages = ['README.md', 'tevm/README.md', 'docs/node/src/content/docs/index.mdx']
	for (const file of readdirSync(new URL(start, root))) {
		if (file.endsWith('.mdx')) pages.push(start + file)
	}
	for (const page of pages) {
		const content = readFileSync(new URL(page, root), 'utf8').replace(/\\\r?\n/g, ' ')
		assert.doesNotMatch(content, floatingInstall, page)
		if (!page.endsWith('/quickstart.mdx') && !page.endsWith('/browsers-and-wasm.mdx')) {
			assert.match(content, /quickstart(?:\.mdx|\/)#standalone-npm-example/, page)
		}
	}
})
