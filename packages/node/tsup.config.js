import { createTsUpOptions } from '@tevm/tsupconfig'

export default {
	...createTsUpOptions({
		entry: ['src/index.ts'],
	}),
	// Keep optional @evmts/zevm external so `@evmts/zevm/browser`'s `new URL('./zevm.wasm', import.meta.url)`
	// resolves relative to `@evmts/zevm` instead of `@tevm/node/dist`.
	external: ['@evmts/zevm', '@evmts/zevm/browser', /^@evmts\/zevm(\/.*)?$/],
	// Use esbuild's tree shaking alone until tsup's extra Rollup pass preserves JSON
	// import attributes (`with` is rewritten to `assert`, which Node 22+ rejects).
	treeshake: false,
	esbuildOptions(options) {
		options.treeShaking = true
		options.supported = { ...options.supported, 'import-attributes': true }
		options.external = [...(options.external ?? []), '@evmts/zevm', '@evmts/zevm/browser']
	},
}
