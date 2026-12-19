import { defineConfig } from 'vitest/config'

// https://vitest.dev/config/ - for docs
export default defineConfig({
	test: {
		include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
		environment: 'node',
		// Nx already runs packages concurrently. Keep CPU-heavy files from competing
		// for the same CI cores while preserving the per-test timeouts and coverage gates.
		fileParallelism: process.env.CI !== 'true',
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
