import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { browser, createTsUpOptions, js, node } from '../src/index.js'

const browserTargets = ['chrome91', 'firefox90', 'edge91', 'safari15', 'ios15', 'opera77']

test('defaults to JavaScript and maps the named presets', () => {
	expect(createTsUpOptions()).toEqual(js)
	expect(js.target).toEqual(browserTargets)
	expect(browser.target).toEqual(browserTargets)
	expect(node.target).toEqual(['node22'])
})

test.for(['es2022', 'toString', ['js']])('rejects unsupported targets such as %j', (target) => {
	expect(() => createTsUpOptions({ target })).toThrow(/js, node, browser/)
})

test('forwards tsup options and allows overriding defaults', () => {
	const options = createTsUpOptions({ target: 'node', external: ['viem'], sourcemap: false })
	expect(options).toMatchObject({
		name: '@tevm/tsupconfig',
		target: ['node22'],
		external: ['viem'],
		sourcemap: false,
	})
})

test('declares the tsup peer imported by the published types', () => {
	const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
	expect(manifest.peerDependencies?.tsup).toEqual(expect.any(String))
})
