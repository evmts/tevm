import { defineConfig } from 'vitest/config'

// https://vitest.dev/config/ - for docs
export default defineConfig({
	test: {
		include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
		environment: 'node',
		// Several CPU-heavy suites compete for the same hosted runner. Keep the
		// per-test deadlines intact and run one file at a time in CI.
		fileParallelism: !process.env.CI,
		coverage: {
			include: ['src/**/*.{js,ts}'],
			exclude: ['src/**/*.{test,spec}.{js,ts}', 'src/abitype.ts', 'src/SerializeToJson.ts'],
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
