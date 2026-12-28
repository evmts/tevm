/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { Package as tsupconfigPkg } from '../../configs/tsupconfig/PACKAGE.js'
import { vitestBench } from '../../factory/bench.js'
import { scopedShell } from '../../factory/scoped-shell.js'
import { Package as pkg_errors } from '../errors/PACKAGE.js'
import { Package as pkg_utils } from '../utils/PACKAGE.js'

const Shell = scopedShell('packages/node')

// packages/contract/PACKAGE.ts is the exemplar for the common shape; this file
// follows it target-for-target. Scripts with no target: `all` and `build`
// are nx aggregates the check suite and the graph replace, `test` is
// `vitest --watch` (interactive), `format`/`format:check` run
// `biome format`, which `biome check` covers, and `package:up` is a
// dependency installer.
const packageJson = S.file('package.json')
const tsconfig = S.file('tsconfig.json')
const tsupConfig = S.file('tsup.config.js')
const typedocConfig = S.file('typedoc.json')
const vitestConfig = S.file('vitest.config.ts')
const biomeConfig = S.file('biome.json')
const rootBiomeConfig = S.file('//biome.json')
// The ../zevm addon is outside the workspace. build-native.mjs records its
// SHA-256 here, so a rebuilt addon re-keys the native test targets.
const nativeAddon = S.file('//factory/native-addon.sha256')

// Sources and tests are separate groups so a spec edit re-keys the test
// targets and nothing else.
const srcs = S.Filegroup({
	srcs: S.glob(['src/**', '!src/**/*.spec.ts', '!src/**/*.test.ts', '!src/**/__snapshots__/**']),
})

const tests = S.Filegroup({
	srcs: S.glob(['src/**/*.spec.ts', 'src/**/*.test.ts', 'src/**/__snapshots__/**', 'fixtures/**']),
})

const benches = S.Filegroup({
	srcs: S.glob(['bench/**']),
})

// Workspace dependencies as data: the build outputs of every workspace:*
// dependency in this manifest, in topological order. createConsoleLogDrain.js
// dynamically imports decodeHardhatConsoleLog from @tevm/utils, so its build is key
// material for build, types, typecheck and docs. Its sources are included
// because vitest.config.ts and src/browserBundle.spec.ts alias @tevm/utils to
// ../utils/src, so the test targets read them directly.
const deps = S.Filegroup({
	srcs: [packageJson, pkg_errors.build, pkg_utils.build, pkg_utils.srcs, S.file('//factory/native-dependencies.json')],
})

// ESM uses tsc's errors/types tree. CommonJS and @tevm/utils use the tsup declarations.
const typeDeps = S.Filegroup({ srcs: [pkg_errors.declarations, pkg_errors.types, pkg_utils.types] })

// build:dist.
const build = Shell.Build({
	bin: S.NodeModule.Bin('tsup'),
	data: [srcs, deps, tsupConfig, tsupconfigPkg.build, tsconfig, packageJson],
	outDirs: ['dist'],
})

// build:types. This package emits declarations with tsup only.
const types = Shell.Build({
	bin: S.NodeModule.Bin('tsup'),
	args: ['--dts-only'],
	data: [srcs, deps, tsupConfig, tsupconfigPkg.build, tsconfig, packageJson, typeDeps, build],
	outDirs: ['dist'],
})

// typecheck. tsconfig excludes the spec files, so tests are not key
// material here.
const typecheck = Shell.Test({
	bin: S.NodeModule.Bin('typescript', 'tsc'),
	args: ['--noEmit'],
	data: [srcs, deps, typeDeps, tsconfig],
})

// The native hardfork regression gate includes the existing fork tests, which
// spawn fixtures/fork-server.cjs. Without this declaration testCoverage fails
// with listen EPERM before those tests can run. Permit only local RPC traffic.
const test = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run'],
	data: [srcs, tests, deps, vitestConfig, tsconfig, nativeAddon],
	sandbox: { network: 'loopback' },
})

// test:coverage.
const testCoverage = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run', '--coverage'],
	data: [srcs, tests, deps, vitestConfig, tsconfig, nativeAddon],
	sandbox: { network: 'loopback' },
})

// The floors are vitest.config.ts's thresholds verbatim.
const coverageGate = S.Alias(testCoverage)

// generate:docs.
const docs = Shell.Build({
	bin: S.NodeModule.Bin('typedoc'),
	data: [srcs, deps, typedocConfig, packageJson],
	outDirs: ['docs'],
})

// The publishable tarball over the manifest's files allowlist.
const pack = S.Npm.Pack({
	manifest: packageJson,
	data: [build, types, srcs],
})

// lint:package. publint and attw run against the packed tarball, not the
// source tree.
const packageLint = Shell.Test({
	command: 'pnpm exec publint --strict . && pnpm exec attw --pack .',
	data: [pack],
})

// Semver as a gate: baseline is the last published @tevm/node declarations
// from the registry, surface is this tree's emit.
const apiCompat = S.Api.Compat({
	baseline: S.Npm.Published({ manifest: packageJson }),
	surface: types,
	manifest: packageJson,
})

// lint:deps.
const depsLint = Shell.Test({
	bin: S.NodeModule.Bin('depcheck'),
	data: [srcs, tests, packageJson],
})

// lint:check. The package biome.json extends the root config, so both are
// key material.
const lint = Shell.Test({
	bin: S.NodeModule.Bin('@biomejs/biome'),
	args: ['check', '.', '--verbose'],
	data: [srcs, tests, biomeConfig, rootBiomeConfig],
})

// lint + format as one Diff: `biome check --write --unsafe` applies lint
// fixes and formatting inside the package.
const format = Shell.Diff({
	bin: S.NodeModule.Bin('@biomejs/biome'),
	args: ['check', '.', '--write', '--unsafe'],
	data: [srcs, tests, biomeConfig, rootBiomeConfig],
	changes: ['**'],
})

// clean. node_modules is left to the workspace's install layer.
const clean = S.Clean({
	targets: [build, types, testCoverage, docs],
	paths: ['dist', 'coverage', 'docs', 'artifacts', 'cache'],
})

// Every check ci.yml runs for this package, as one suite:
// `smthrs //packages/node:check`.
const check = S.Suite({
	tests: [lint, typecheck, test, coverageGate, depsLint, packageLint],
})

const bench = vitestBench('packages/node', {
	data: [srcs, benches, deps, tsconfig],
	sandbox: { network: 'loopback' },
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
