import { defineConfig } from 'vitest/config'

// https://vitest.dev/config/ - for docs
export default defineConfig({
	test: {
		include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
		environment: 'node',
		// Serialize CPU-heavy files within Vitest. The Nx target also runs coverage
		// alone so other packages cannot starve these tests on shared CI runners.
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
