import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
		environment: 'node',
		coverage: {
			provider: 'v8',
			include: ['src/**/*.{js,ts,tsx}'],
			exclude: ['src/**/*.{spec,test}.{ts,tsx}', 'src/tests/**'],
			reporter: ['text', 'json-summary'],
			thresholds: {
				autoUpdate: false,
				lines: 48,
				functions: 42,
				branches: 43,
				statements: 48,
			},
		},
	},
})
