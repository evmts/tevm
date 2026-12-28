import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

// Run against the actual dist entries. Source aliases can hide duplicate constructors
// and eager imports introduced by the package bundler.
for (const mode of ['import', 'require']) {
	test(`engine starts without viem and preserves BaseError identity (${mode})`, () => {
		const source = `
			import assert from 'node:assert/strict'
			import { createRequire, registerHooks } from 'node:module'
			const require = createRequire(process.cwd() + '/package.json')
			const load = ${mode === 'import' ? 'name => import(name)' : 'require'}
			const hooks = registerHooks({
				resolve(name, context, next) {
					if (/^(viem|@tevm\\/utils)(\\/|$)/.test(name)) throw new Error('eager dependency: ' + name)
					return next(name, context)
				}
			})
			const { NativeRpcError, createZevmEngine } = await load('@tevm/node')
			const { BaseError } = await load('@tevm/errors/base')
			const engine = createZevmEngine({ chainId: 31337, nativeDispatch: 'sync' })
			try {
				assert.equal(await engine.request({ method: 'eth_chainId' }), '0x7a69')
			} finally {
				await engine.close()
			}
			hooks.deregister()
			const errors = await load('@tevm/errors')
			assert.equal(BaseError, errors.BaseError)
			assert(new NativeRpcError({ code: -32603, message: 'Internal error' }) instanceof errors.BaseError)
		`
		const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
			cwd: new URL('../packages/node/', import.meta.url),
			encoding: 'utf8',
		})
		assert.ifError(result.error)
		assert.equal(result.signal, null, `child received ${result.signal}: ${result.stderr}`)
		assert.equal(result.status, 0, result.stderr)
	})
}
