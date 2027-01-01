import { defineConfig } from 'vitest/config'

// https://vitest.dev/config/ - for docs
export default defineConfig({
	test: {
		include: [
			'src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
			'test/historicalReplay.spec.ts',
			'test/historicalMetadata.spec.ts',
			'test/historicalEvm.spec.ts',
			...(process.env['TEVM_CONTRACT_FORMAL'] === '1' ? ['test/historicalFormal.spec.ts'] : []),
		],
		environment: 'node',
		setupFiles: ['../../test/vitest-matchers/utils.ts'],
		coverage: {
			include: ['src/**/*.js'],
			provider: 'v8',
			reporter: ['text', 'json-summary', 'json'],
			thresholds: {
				autoUpdate: false,
				lines: 100,
				functions: 100,
				branches: 100,
				statements: 100,
			},
		},
	},
})
