import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { verifyQuickstart } from './verify-npm-quickstart.mjs'

const guide = readFileSync(new URL('../docs/node/src/content/docs/start/quickstart.mdx', import.meta.url), 'utf8')

// Offline fixtures exercise Node's actual module loader. The networked check
// installs published packages instead and is run explicitly in a clean sandbox.
function installFixtures(dir) {
	const { dependencies } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
	for (const name of ['tevm', 'viem']) {
		const path = join(dir, 'node_modules', name)
		mkdirSync(path, { recursive: true })
		writeFileSync(
			join(path, 'package.json'),
			JSON.stringify({ name, version: dependencies[name], exports: './index.mjs' }),
		)
		writeFileSync(
			join(path, 'index.mjs'),
			'export const createMemoryClient = () => ({ getBlockNumber: async () => 0n })',
		)
	}
}

test('run the npm example in an empty directory and remove its installation', () => {
	let project
	const result = verifyQuickstart(guide, (dir) => {
		project = dir
		assert.equal(existsSync(join(dir, 'node_modules')), false)
		const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
		assert.deepEqual(manifest.overrides, {
			viem: '$viem',
			'@tevm/actions': '1.0.0-next.149',
			'@ethereumjs/evm': '10.1.3',
		})
		installFixtures(dir)
	})
	assert.equal(result.tevm, '1.0.0-next.149')
	assert.equal(result.viem, '2.46.0')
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
		guide.replace('npm install --ignore-scripts', 'npm install'),
	]) {
		assert.notEqual(text, guide)
		assert.throws(() => verifyQuickstart(text, () => assert.fail('unexpected install')), /Expected|exact version/)
	}
})

test('rejects a different installed version even when the code runs', () => {
	for (const name of ['tevm', 'viem']) {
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
		'export const createMemoryClient = () => ({ getBlockNumber: async () => 42n })',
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
			/npm-start.mjs|block height/,
		)
		assert.equal(existsSync(project), false)
	}
})

test('executes the documented import and ignores the workspace-only examples', () => {
	const broken = guide.replace("from 'tevm'", "from 'tevm-missing'")
	assert.throws(() => verifyQuickstart(broken, installFixtures), /ERR_MODULE_NOT_FOUND/)
	const workspace = `${guide}\n## Workspace example\n\`\`\`js\nbad code!\n\`\`\``
	verifyQuickstart(workspace, installFixtures)
})

const bareInstall = /\b(?:npm|pnpm|yarn|bun)[ \t]+(?:i|install|add)\b[^\n`;&|]*[ \t]['"]?tevm['"]?(?=[ \t\n`;&|]|$)/

test('rejects bare tevm installs without flagging external plugins', () => {
	for (const command of ['npm install tevm viem', 'pnpm add -D tevm', 'yarn add viem tevm', 'bun add "tevm"']) {
		assert.match(command, bareInstall)
	}
	assert.doesNotMatch('pnpm add -D vite @tevm/vite-plugin@rc @tevm/ts-plugin@rc', bareInstall)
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
		assert.doesNotMatch(content, bareInstall, page)
		if (!page.endsWith('/quickstart.mdx') && !page.endsWith('/browsers-and-wasm.mdx')) {
			assert.match(content, /quickstart(?:\.mdx|\/)#standalone-npm-example/, page)
		}
	}
})
