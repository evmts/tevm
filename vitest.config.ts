import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		exclude: [
			'**/.worktrees/**',
			'**/vendor/**',
			'**/.jj/**',
			'**/artifacts/**',
			'**/bundler-packages/**',
			...configDefaults.exclude,
		],
	},
})
