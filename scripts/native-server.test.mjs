import assert from 'node:assert/strict'
import { realpathSync } from 'node:fs'
import { test } from 'node:test'

// Resolve from the same package as native-server.mjs, even before the dist builds.
for (const name of ['memory-client', 'server']) {
	test(`native server resolves the workspace @tevm/${name}`, () => {
		const installed = new URL(import.meta.resolve(`@tevm/${name}/package.json`))
		const workspace = new URL(`../packages/${name}/package.json`, import.meta.url)
		assert.equal(realpathSync(installed), realpathSync(workspace))
	})
}
