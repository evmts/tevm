import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	getNodeModule,
	importNativeNode,
	isServerRuntime,
	loadNativeNode,
	NATIVE_UNAVAILABLE,
} from './loadNativeNode.js'

afterEach(() => {
	vi.unstubAllGlobals()
})

describe('loadNativeNode', () => {
	it.each([
		[{ versions: { node: '20.11.0' } }, true],
		[{ versions: { bun: '1.2.0' } }, true],
		[{ versions: { deno: '2.0.0' } }, true],
		[{ versions: {} }, false],
		[{ env: {} }, false],
		[undefined, false],
	])('detects a server runtime from process %j', (process, expected) => {
		vi.stubGlobal('process', process)
		expect(isServerRuntime()).toBe(expected)
	})

	it('imports and drives the native ESM addon without getBuiltinModule', async () => {
		const NativeNode = await importNativeNode()
		const native = new NativeNode({ chain_id: 5 })
		try {
			expect(native.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}')).toBe(
				'{"jsonrpc":"2.0","id":1,"result":"0x5"}',
			)
		} finally {
			native.close()
		}
	})

	it('returns undefined without process.getBuiltinModule and throws an actionable error without createRequire', () => {
		vi.stubGlobal('process', { versions: { node: '20.11.0' } })
		expect(getNodeModule()).toBeUndefined()
		expect(() => loadNativeNode(undefined)).toThrow(NATIVE_UNAVAILABLE)
		expect(NATIVE_UNAVAILABLE).toMatch(/Node\.js, Bun, or Deno/)
	})
})
