import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		environment: 'node',
		globals: true,
		setupFiles: [],
		coverage: {
			provider: 'v8',
			include: ['src/**/*.{js,ts}'],
			exclude: ['src/**/*.spec.ts'],
			reporter: ['text', 'json-summary', 'json'],
			thresholds: {
				autoUpdate: false,
				lines: 95,
				functions: 95,
				branches: 95,
				statements: 95,
			},
		},
	},
})
