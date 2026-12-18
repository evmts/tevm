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
		},
	},
})
