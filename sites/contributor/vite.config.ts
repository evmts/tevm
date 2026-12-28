import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
	base: './',
	plugins: [react()],
	server: { port: 4310 },
	preview: { port: 4311 },
	build: { target: 'es2022' },
	test: {
		// Keep the stylesheet available to the responsive navigation tests.
		css: { include: [/styles\.css\?raw$/] },
		coverage: {
			provider: 'v8',
			include: ['src/data.ts'],
			reporter: ['text', 'json-summary'],
		},
	},
})
