/// <reference path="../smithers.d.ts" />
const S = Smithers

import { vitestBench } from '../factory/bench.js'
import { scopedShell } from '../factory/scoped-shell.js'
import { Package as pkg_actions } from '../packages/actions/PACKAGE.js'
import { Package as pkg_common } from '../packages/common/PACKAGE.js'
import { Package as pkg_memory_client } from '../packages/memory-client/PACKAGE.js'
import { Package as pkg_server } from '../packages/server/PACKAGE.js'

const Shell = scopedShell('cli')

// The tevm CLI: an ink (React) terminal app compiled with tsc and tested with vitest.
const packageJson = S.file('package.json')
const tsconfig = S.file('tsconfig.json')
const vitestConfig = S.file('vitest.config.ts')
const biomeConfig = S.file('biome.json')
const rootBiomeConfig = S.file('//biome.json')

const srcs = S.Filegroup({
	srcs: S.glob(['src/**', '!src/**/*.spec.ts', '!src/**/*.spec.tsx', '!src/**/*.test.ts', '!src/tests/**']),
})

const tests = S.Filegroup({
	srcs: S.glob(['src/**/*.spec.ts', 'src/**/*.spec.tsx', 'src/**/*.test.ts', 'src/tests/**']),
})

const benches = S.Filegroup({
	srcs: S.glob(['bench/**']),
})

// The compile and generate commands load the target project's Solidity tools.
const deps = S.Filegroup({
	srcs: [packageJson, pkg_actions.build, pkg_common.build, pkg_memory_client.build, pkg_server.build],
})

const compile = Shell.Build({
	bin: S.NodeModule.Bin('typescript', 'tsc'),
	args: ['--skipLibCheck'],
	data: [srcs, deps, pkg_actions.types, pkg_common.types, pkg_memory_client.types, pkg_server.types, tsconfig],
	outDirs: ['dist'],
})

// Editor projects link to this installed native host; no registry lockfile is copied.
const build = S.Filegroup({ srcs: [compile] })

const dev = Shell.Run({
	bin: S.NodeModule.Bin('tsx'),
	args: ['src/cli.tsx'],
	data: [srcs, deps],
})

const testVitest = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run'],
	data: [srcs, tests, deps, build, vitestConfig],
	secrets: [S.Secret('TEVM_TEST_ALCHEMY_KEY'), S.Secret('TEVM_RPC_URLS_MAINNET'), S.Secret('TEVM_RPC_URLS_OPTIMISM')],
	sandbox: { network: true },
})

const test = S.Alias(testVitest)

const testCoverage = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run', '--coverage'],
	data: [srcs, tests, deps, build, vitestConfig],
	secrets: [S.Secret('TEVM_TEST_ALCHEMY_KEY'), S.Secret('TEVM_RPC_URLS_MAINNET'), S.Secret('TEVM_RPC_URLS_OPTIMISM')],
	sandbox: { network: true },
})

const lint = Shell.Test({
	bin: S.NodeModule.Bin('@biomejs/biome'),
	args: ['check', '.', '--verbose'],
	data: [srcs, tests, biomeConfig, rootBiomeConfig],
})

const format = Shell.Diff({
	bin: S.NodeModule.Bin('@biomejs/biome'),
	args: ['check', '.', '--write', '--unsafe'],
	data: [srcs, tests, biomeConfig, rootBiomeConfig],
	changes: ['**'],
})

const depsLint = Shell.Test({
	bin: S.NodeModule.Bin('depcheck'),
	args: ['--ignores=@tevm/bundler-cache,@tevm/config,effect,solc'],
	data: [srcs, tests, packageJson],
})

const pack = S.Npm.Pack({
	manifest: packageJson,
	data: [build, srcs],
})

const packageLint = Shell.Test({
	command: 'pnpm exec publint --strict . && pnpm exec attw --pack .',
	data: [pack],
})

const clean = S.Clean({
	targets: [compile, testCoverage],
	paths: ['dist', 'coverage'],
})

const check = S.Suite({
	tests: [lint, testVitest, depsLint],
})

const bench = vitestBench('cli', {
	data: [srcs, benches, deps, tsconfig],
	sandbox: { network: 'loopback' },
})

export const Package = S.Package({
	targets: {
		bench,
		benches,
		build,
		check,
		clean,
		depsLint,
		dev,
		format,
		lint,
		pack,
		packageLint,
		srcs,
		test,
		testCoverage,
		testVitest,
		tests,
	},
})
