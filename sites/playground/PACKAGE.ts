/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { scopedShell } from '../../factory/scoped-shell.js'

const Shell = scopedShell('sites/playground')

// The playground uses the published viem package and has no workspace dependencies.
const packageJson = S.file('package.json')
const tsconfig = S.file('tsconfig.json')
const viteConfig = S.file('vite.config.ts')
const indexHtml = S.file('index.html')

const srcs = S.Filegroup({
	srcs: S.glob(['src/**', 'public/**']),
})

const tests = S.Filegroup({
	srcs: S.glob(['test/**']),
})

const test = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run'],
	data: [srcs, tests, viteConfig, tsconfig, packageJson],
})

const build = Shell.Build({
	bin: S.NodeModule.Bin('vite'),
	args: ['build'],
	data: [srcs, viteConfig, tsconfig, indexHtml, packageJson],
	outDirs: ['dist'],
})

// dev. The vite dev server.
const dev = Shell.Serve({
	bin: S.NodeModule.Bin('vite'),
	data: [srcs, viteConfig, tsconfig, indexHtml],
	readiness: { port: 5173 },
})

// preview. Serves the build output.
const preview = Shell.Serve({
	bin: S.NodeModule.Bin('vite'),
	args: ['preview'],
	data: [build],
	readiness: { port: 4173 },
})

export const Package = S.Package({
	targets: {
		build,
		dev,
		preview,
		srcs,
		test,
	},
})
