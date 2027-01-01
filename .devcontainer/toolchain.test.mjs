import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const { build } = JSON.parse(read('devcontainer.json').replace(/^\s*\/\/.*$/gm, ''))
const dockerfile = read(build.dockerfile)

test('the dev container checks the Node version pinned in .nvmrc', () => {
	const node = read('../.nvmrc').trim()
	assert.equal(dockerfile.match(/^FROM .*\/javascript-node:(\d+)-/m)?.[1], node.split('.')[0])
	assert.ok(dockerfile.includes(`test "$(node --version)" = "v${node}"`))
})

test('the dev container prepares the pnpm version pinned in package.json', () => {
	const { packageManager } = JSON.parse(read('../package.json'))
	assert.equal(dockerfile.match(/\bpnpm@[\d.]+/)?.[0], packageManager)
	assert.ok(dockerfile.includes(`corepack prepare ${packageManager} --activate`))
	assert.ok(dockerfile.includes(`test "$(pnpm --version)" = "${packageManager.split('@')[1]}"`))
})
