import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
		environment: 'node',
		testTimeout: 120_000,
		hookTimeout: 120_000,
		coverage: {
			include: ['src/**/*.js'],
			exclude: ['src/cli.js'],
			provider: 'v8',
			reporter: ['text', 'json-summary', 'json'],
			thresholds: {
				autoUpdate: false,
				lines: 80,
				functions: 80,
				branches: 70,
				statements: 80,
			},
		},
	},
})
