import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('Stax navigation and docs point readers to its public repository while hosting is pending', async () => {
	for (const path of [
		'README.md',
		'.smithers/FACTORY.ts',
		'.smithers/home.json',
		'docs/node/astro.config.mjs',
		'docs/node/src/content/docs/index.mdx',
		'docs/node/src/content/docs/concepts/what-is-tevm.mdx',
		'docs/node/src/content/docs/reference/overview.mdx',
	]) {
		const source = await readFile(new URL(`../../${path}`, import.meta.url), 'utf8')
		assert.doesNotMatch(source, /https?:\/\/sta(?:ck|x)\.tevm\.sh\b/i, path)
		assert.match(source, /https:\/\/github\.com\/evmts\/stax\b/, path)
	}
})
