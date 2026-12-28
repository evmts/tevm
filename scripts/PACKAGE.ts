/// <reference path="../smithers.d.ts" />
const S = Smithers

// Monorepo maintenance scripts as targets. The manifest's only script,
// `test`, is an `echo ... && exit 1` placeholder and is not declared.
// parity/run-suite.sh is consumed by //test and gemini.ts is a one-off
// zig-analysis helper with no script entry, so neither appears here.
const findMissingJsdocScript = S.file('jsdoc-helper/find-missing-jsdoc.js')
const addJsdocScript = S.file('jsdoc-helper/add-jsdoc.js')
const batchAddJsdocScript = S.file('jsdoc-helper/batch-add-jsdoc.js')
const createBarrelFilesScript = S.file('createBarrelFiles.ts')
const updateBiomeConfigScript = S.file('updateBiomeConfig.ts')
const publishGuardSources = S.Filegroup({
	srcs: S.glob([
		'prepare-changeset-publish.mjs',
		'factory/verify-publish-smoke.mjs',
		'factory/lib.mjs',
		'publish-changesets.sh',
		'publish-changeset-layers.mjs',
		'publish-registry-integrity.mjs',
		'verify-published-zevm.mjs',
	]),
})
const publishGuardTests = S.Filegroup({
	srcs: S.glob([
		'prepare-changeset-publish*.test.mjs',
		'factory/verify-publish-smoke*.test.mjs',
		'test-support/publish-fuzz.mjs',
	]),
})
const pnpmPublishWrapperScript = S.file('pnpm-publish-wrapper/pnpm')
const zigFuzzRunnerTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/fuzz/run-zig-fuzz-remote.test.mjs'],
	data: [S.Filegroup({ srcs: S.glob(['fuzz/run-zig-fuzz-*.mjs', 'fuzz/run-zig-fuzz-linux.sh']) })],
})
// CI checks the onboarding pages without network access. The external
// integration suite separately installs the published packages from npm.
const npmQuickstartTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/verify-npm-quickstart.test.mjs'],
	data: [
		S.file('verify-npm-quickstart.mjs'),
		S.file('verify-npm-quickstart.test.mjs'),
		S.file('//README.md'),
		S.file('//tevm/README.md'),
		S.file('//docs/node/src/content/docs/index.mdx'),
		S.Filegroup({ srcs: S.glob(['//docs/node/src/content/docs/start/*.mdx']) }),
	],
})
const npmQuickstartLive = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/verify-npm-quickstart.mjs'],
	data: [S.file('verify-npm-quickstart.mjs'), S.file('//docs/node/src/content/docs/start/quickstart.mdx')],
	sandbox: { network: true },
})
// context7-config.test.mjs validates //context7.json against a vendored copy of the
// Context7 schema and checks which docs pages Context7 would index (#2058).
const context7ConfigTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/context7-config.test.mjs'],
	data: [
		S.file('context7-config.test.mjs'),
		S.file('context7.schema.json'),
		S.file('//context7.json'),
		S.Filegroup({ srcs: S.glob(['//docs/**/*.md', '//docs/**/*.mdx', '//tevm/**/*.md', '//tevm/**/*.mdx']) }),
	],
})
const publishJsrScript = S.file('publish-jsr.js')
const tevmJsrJson = S.file('//tevm/jsr.json')
const tevmPackageJson = S.file('//tevm/package.json')

// Everything the jsdoc-helper scripts walk.
const packageSources = S.Filegroup({
	srcs: S.glob(['//packages/**/src/**']),
})

// find-missing-jsdoc.js lists exported symbols missing JSDoc across the
// packages. A pure node script: no model API, no network.
const findMissingJsdoc = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/jsdoc-helper/find-missing-jsdoc.js'],
	data: [packageSources, findMissingJsdocScript],
})

// add-jsdoc.js inserts skeleton JSDoc above undocumented exports in one
// file; the operator passes the file path at invocation. Regex-based like
// the finder, so no secret and no network.
const addJsdoc = S.Shell.Diff({
	bin: S.Runtime.bin,
	args: ['scripts/jsdoc-helper/add-jsdoc.js'],
	data: [packageSources, addJsdocScript],
	changes: ['//packages/**/src/**'],
})

// batch-add-jsdoc.js spawns add-jsdoc.js for every eligible file under a
// directory (packages here).
const batchAddJsdoc = S.Shell.Diff({
	bin: S.Runtime.bin,
	args: ['scripts/jsdoc-helper/batch-add-jsdoc.js', 'packages'],
	data: [packageSources, batchAddJsdocScript],
	changes: ['//packages/**/src/**'],
})

// The operator passes the source directory to regenerate at invocation.
const createBarrelFiles = S.Shell.Diff({
	bin: S.Mise.bin('bun'),
	args: ['scripts/createBarrelFiles.ts'],
	data: [packageSources, createBarrelFilesScript],
	changes: ['//packages/**/src/**/index.js', '//packages/**/src/**/index.ts'],
})

// updateBiomeConfig.ts regenerates the root biome config's ignore list
// from the tree. Committed codegen: check fails on drift, --write updates.
const updateBiomeConfig = S.Generate({
	bin: S.Mise.bin('bun'),
	args: ['scripts/updateBiomeConfig.ts'],
	data: [updateBiomeConfigScript, S.file('//biome.json')],
	changes: ['//biome.json'],
})

// prepare-changeset-publish.mjs validates publishable manifests, facade parity,
// cross-package symbols, and @evmts/zevm registry resolution before publish.
const prepareChangesetPublish = S.Shell.Run({
	bin: S.Runtime.bin,
	args: ['scripts/prepare-changeset-publish.mjs'],
	data: [publishGuardSources],
})

const prepareChangesetPublishTest = S.Shell.Test({
	bin: S.PackageManager.bin,
	args: ['-w', 'run', 'release:verify:test'],
	data: [
		S.file('//package.json'),
		S.file('//pnpm-workspace.yaml'),
		S.file('//.changeset/config.json'),
		tevmJsrJson,
		S.Filegroup({ srcs: S.glob(['//**/package.json', '//**/src/**', '//**/tsup.config.*', '//tevm/index.d.*']) }),
		publishGuardSources,
		publishGuardTests,
		pnpmPublishWrapperScript,
	],
})

// publish-jsr.js rewrites tevm/jsr.json to the workspace version and runs
// `jsr publish --allow-slow-types` (installing the jsr CLI globally if
// missing). JSR auth is OIDC from CI, so no token secret.
// //tevm:publishJsr is the declarative form of this publish.
const publishJsr = S.Shell.Run({
	bin: S.Runtime.bin,
	args: ['scripts/publish-jsr.js'],
	data: [publishGuardSources, publishJsrScript, tevmJsrJson, tevmPackageJson],
	sandbox: { network: true },
	approval: 'required',
})

export const Package = S.Package({
	targets: {
		addJsdoc,
		batchAddJsdoc,
		context7ConfigTest,
		createBarrelFiles,
		findMissingJsdoc,
		npmQuickstartLive,
		npmQuickstartTest,
		prepareChangesetPublish,
		prepareChangesetPublishTest,
		publishJsr,
		updateBiomeConfig,
		zigFuzzRunnerTest,
	},
})
