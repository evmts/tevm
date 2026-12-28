import { createTsUpOptions } from '@tevm/tsupconfig'

export default [
	createTsUpOptions({
		entry: ['src/index.js', 'src/cli.js'],
		exclude: ['**/*.spec.ts', '**/*.test.ts'],
	}),
	// The browser half of an exported HTML replay. It is embedded in the page, so every dependency is bundled.
	createTsUpOptions({
		entry: { 'replay-page': 'src/replay/pageRuntime.js' },
		target: 'browser',
		format: ['iife'],
		platform: 'browser',
		noExternal: [/.*/],
		skipNodeModulesBundle: false,
		sourcemap: false,
		minify: true,
		dts: false,
	}),
]
