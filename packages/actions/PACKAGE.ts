/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { Package as tsupconfigPkg } from '../../configs/tsupconfig/PACKAGE.js'
import { vitestBench } from '../../factory/bench.js'
import { scopedShell } from '../../factory/scoped-shell.js'
import { Package as pkg_node } from '../node/PACKAGE.js'

const Shell = scopedShell('packages/actions')

// packages/contract/PACKAGE.ts is the exemplar for the packages/* shape. This file
// differs in three places: the tsc declaration emit into types/, tests that
// need live RPC endpoints, and the vitest setup files outside the package.
const packageJson = S.file('package.json')
const tsconfig = S.file('tsconfig.json')
const testTsconfig = S.file('tsconfig.test.json')
const tsupConfig = S.file('tsup.config.ts')
const typedocConfig = S.file('typedoc.json')
const vitestConfig = S.file('vitest.config.ts')
const biomeConfig = S.file('biome.json')
const rootBiomeConfig = S.file('//biome.json')

const srcs = S.Filegroup({
	srcs: S.glob(['src/**', '!src/**/*.spec.ts', '!src/**/*.test.ts', '!src/**/__snapshots__/**']),
})

const tests = S.Filegroup({
	srcs: S.glob([
		'src/**/*.spec.ts',
		'src/**/*.test.ts',
		'src/**/__snapshots__/**',
		'fixtures/tokens.ts',
		'test/historical/**',
	]),
})

const benches = S.Filegroup({
	srcs: S.glob(['bench/**']),
})

const deps = S.Filegroup({ srcs: [packageJson, pkg_node.build] })

const typeDeps = S.Filegroup({ srcs: [pkg_node.types] })

const build = Shell.Build({
	bin: S.NodeModule.Bin('tsup'),
	data: [srcs, deps, tsupConfig, tsupconfigPkg.build, tsconfig, packageJson],
	outDirs: ['dist'],
})

const types = Shell.Build({
	bin: S.NodeModule.Bin('tsup'),
	args: ['--dts-only'],
	data: [srcs, deps, tsupConfig, tsupconfigPkg.build, tsconfig, packageJson, typeDeps, build],
	outDirs: ['dist'],
})

// The second half of build:types: tsc emits declarations into the tsconfig
// outDir (types/), which the manifest's files list ships beside dist.
const declarations = Shell.Build({
	bin: S.NodeModule.Bin('typescript', 'tsc'),
	args: ['--emitDeclarationOnly', '--declaration'],
	data: [srcs, deps, tsconfig],
	outDirs: ['types'],
})

const typecheck = Shell.Test({
	bin: S.NodeModule.Bin('typescript', 'tsc'),
	args: ['--noEmit', '-p', 'tsconfig.test.json'],
	data: [srcs, tests, benches, deps, tsconfig, testTsconfig],
})

// Native action tests run locally without external RPC services.
const test = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run'],
	data: [srcs, tests, deps, vitestConfig, tsconfig],
})

const testCoverage = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run', '--coverage'],
	data: [srcs, tests, deps, vitestConfig, tsconfig],
})

const coverageGate = S.Alias(testCoverage)

const docs = Shell.Build({
	bin: S.NodeModule.Bin('typedoc'),
	data: [srcs, deps, typedocConfig, packageJson],
	outDirs: ['docs'],
})

const pack = S.Npm.Pack({
	manifest: packageJson,
	data: [build, types, declarations, srcs],
})

const packageLint = Shell.Test({
	command: 'pnpm exec publint --strict . && pnpm exec attw --pack .',
	data: [pack],
})

// actions is the largest public surface (every tevm_* and eth_* handler) and
// the most common source of accidental breaking changes, so this gate matters
// most here.
const apiCompat = S.Api.Compat({
	baseline: S.Npm.Published({ manifest: packageJson }),
	surface: types,
	manifest: packageJson,
})

// Validate dependencies on the native wire types and viem ABI helpers.
const depsLint = Shell.Test({
	bin: S.NodeModule.Bin('depcheck'),
	args: [],
	data: [srcs, tests, packageJson],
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

const clean = S.Clean({
	targets: [build, types, declarations, testCoverage, docs],
	paths: ['dist', 'types', 'coverage', 'docs', 'artifacts', 'cache'],
})

const check = S.Suite({
	tests: [lint, typecheck, coverageGate, depsLint, packageLint],
})

const bench = vitestBench('packages/actions', {
	data: [srcs, benches, deps, tsconfig],
})

export const Package = S.Package({
	targets: {
		bench,
		benches,
		apiCompat,
		build,
		check,
		clean,
		coverageGate,
		declarations,
		depsLint,
		docs,
		format,
		lint,
		pack,
		packageLint,
		srcs,
		test,
		testCoverage,
		tests,
		typecheck,
		types,
	},
})
