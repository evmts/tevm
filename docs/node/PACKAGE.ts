/// <reference path="../../smithers.d.ts" />
const S = Smithers
import { scopedShell } from '../../factory/scoped-shell.js'

const Shell = scopedShell('docs/node')

// The tevm.sh docs site (Astro + Starlight) and its executable documentation tests.
const packageJson = S.file('package.json')
const tsconfig = S.file('tsconfig.json')
const astroConfig = S.file('astro.config.mjs')
const vitestConfig = S.file('vitest.config.ts')

const srcs = S.Filegroup({
	srcs: S.glob(['src/**', 'public/**']),
})

const tests = S.Filegroup({
	srcs: S.glob(['tests/**']),
})

const deps = S.Filegroup({ srcs: [packageJson] })

// build. Runs the static Astro + Starlight build (including link validation).
const build = Shell.Build({
	bin: S.NodeModule.Bin('astro'),
	args: ['build'],
	data: [srcs, deps, astroConfig, packageJson],
	outDirs: ['dist'],
})

// dev. The Astro dev server.
const dev = Shell.Serve({
	bin: S.NodeModule.Bin('astro'),
	args: ['dev'],
	data: [srcs, deps, astroConfig],
	readiness: { port: 4321 },
})

// preview. Serves the built Starlight static output.
const preview = Shell.Serve({
	bin: S.NodeModule.Bin('astro'),
	args: ['preview'],
	data: [build],
	readiness: { port: 4321 },
})

// test. Runs the executable documentation Vitest suite in one-shot mode.
const test = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run'],
	data: [tests, deps, vitestConfig, tsconfig],
	sandbox: { network: true },
})

// typecheck. Runs Astro and TypeScript checking across Starlight sources and tests.
const typecheck = Shell.Test({
	bin: S.NodeModule.Bin('astro'),
	args: ['check'],
	data: [srcs, tests, deps, astroConfig, tsconfig],
})

export const Package = S.Package({
	targets: {
		build,
		dev,
		preview,
		srcs,
		test,
		tests,
		typecheck,
	},
})
