/// <reference path="../smithers.d.ts" />
const S = Smithers

import { Package as errors } from '../packages/errors/PACKAGE.js'

const policy = S.Filegroup({
	srcs: S.glob(['policy.json', 'policy.schema.json', 'schemas/**']),
})

const issueForms = S.Filegroup({
	srcs: S.glob(['//.github/ISSUE_TEMPLATE/**', '//.github/labels.yml']),
})

const conventions = S.Filegroup({
	srcs: S.glob(['//AGENTS.md', '//CONTRIBUTING.md', '//SECURITY.md', '//.smithers/UI.json', 'README.md']),
})

const scripts = S.Filegroup({
	srcs: S.glob(['//scripts/factory/**']),
})

const declarations = S.Filegroup({
	srcs: S.glob([
		'//WORKSPACE.ts',
		'//PACKAGE.ts',
		'//**/PACKAGE.ts',
		'//factory/bench.ts',
		'//factory/scoped-shell.ts',
		'//smithers.d.ts',
		'//tsconfig.factory.json',
	]),
})

const queue = S.Filegroup({
	srcs: S.glob(['queue/**']),
})

const repositoryMetadataInputs = S.Filegroup({
	srcs: S.glob(['//**/package.json', '//.github/workflows/*.yml', '//.github/workflows/*.yaml']),
})

const contributorDataInputs = S.Filegroup({
	srcs: S.glob([
		'//.smithers/UI.json',
		'//.smithers/factory.json',
		'//.smithers/home.json',
		'//.smithers/coding-project.json',
		'//.smithers/history/mythical.json',
		'//.agents/uphill/lighthouse-snapshot.json',
		'//.github/ISSUE_TEMPLATE/*.yml',
		'//sites/contributor/src/generated/factory-data.json',
	]),
})

const smithersCloudInputs = S.Filegroup({
	srcs: S.glob([
		'//.smithers/FACTORY.ts',
		'//.smithers/factory.json',
		'//.smithers/home.json',
		'//.smithers/coding-project.json',
		'//.smithers/workflows/**',
		'//.smithers/flows/**',
		'//.smithers/wiki/**',
		'//.smithers/history/**',
		'//.smithers/playground/**',
	]),
})

const docsLlmsInputs = S.Filegroup({
	srcs: S.glob(['//docs/node/src/content/docs/**', '//docs/node/public/llms.txt']),
})

const policyLint = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/check-policy.mjs'],
	data: [
		policy,
		issueForms,
		conventions,
		scripts,
		S.file('//package.json'),
		S.file('//nx.json'),
		S.file('//WORKSPACE.ts'),
		S.file('//smithers.d.ts'),
		S.file('//.gitmodules'),
		S.file('//mise.toml'),
		S.file('//.github/workflows/factory-configure.yml'),
		S.file('//.github/workflows/factory-intake.yml'),
		S.file('//.github/workflows/factory-issue.yml'),
	],
})

const queueLint = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/queue-lint.mjs'],
	data: [queue, scripts],
})

const issueIntakeTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/issue-intake.test.mjs'],
	data: [policy, scripts],
})

const changesetCandidateTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/changeset-candidate.test.mjs', 'scripts/factory/historical-candidate.test.mjs'],
	data: [scripts],
})

// Install-free historical suites load real runtime modules directly from source.
const historicalRuntimeTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'packages/errors/test/historicalGraph.test.mjs', 'packages/server/test/historicalStreams.test.mjs'],
	data: [
		S.Filegroup({
			srcs: S.glob([
				'//packages/errors/src/**/*.js',
				'//packages/errors/package.json',
				'//packages/errors/test/historicalGraph.test.mjs',
				'//packages/server/test/historicalStreams.test.mjs',
				'//packages/server/package.json',
				'//packages/server/src/internal/extractJsonRpcFrames.js',
				'//packages/server/src/internal/getRequestBody.js',
				'//packages/server/src/errors/ReadRequestBodyError.js',
			]),
		}),
	],
})

const conformanceCorpusTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/fetch-conformance-corpus.test.mjs'],
	data: [scripts],
})

const nativeAddonStampTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/native-addon-stamp.test.mjs'],
	data: [scripts],
})

const labelsTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/labels.mjs'],
	data: [issueForms, scripts],
})

const declarationsTypecheck = S.Shell.Test({
	bin: S.NodeModule.Bin('typescript', 'tsc'),
	args: ['-p', 'tsconfig.factory.json', '--pretty', 'false'],
	data: [declarations],
})

const shellScopeLint = S.Shell.Test({
	command: 'node --test scripts/factory/scope-declarations.test.mjs && node scripts/factory/scope-declarations.mjs',
	data: [declarations, scripts],
})

// PR #2091 was an 85-manifest provenance repair after the repository rename.
// Keep that invariant deterministic and offer the same one-rule codegen sweep.
const repositoryMetadataLint = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/repository-metadata.mjs'],
	data: [repositoryMetadataInputs, scripts],
})

const repositoryMetadataWrite = S.Shell.Diff({
	bin: S.Runtime.bin,
	args: ['scripts/factory/repository-metadata.mjs', '--write'],
	data: [repositoryMetadataInputs, scripts],
	changes: ['package.json', '**/package.json', '.github/workflows/*.yml', '.github/workflows/*.yaml'],
})

// PR #1971 accumulated conflict markers in generated docs and PR #1822
// removed an accidental gitlink. Both are deterministic source-integrity
// failures and do not need an agent seat.
const sourceIntegrity = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/source-integrity.mjs'],
	data: [S.gitDiff(), scripts],
})

// The portal consumes policy, issue-form, and local Smithers-plugin facts as
// one checked-in deterministic artifact. This keeps contributor calls to
// action aligned with the executable factory instead of hand-copying labels
// and target names into React.
const contributorDataLint = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/contributor-data.mjs'],
	data: [policy, conventions, contributorDataInputs, scripts],
})

const contributorDataWrite = S.Shell.Diff({
	bin: S.Runtime.bin,
	args: ['scripts/factory/contributor-data.mjs', '--write'],
	data: [policy, conventions, contributorDataInputs, scripts],
	changes: ['sites/contributor/src/generated/factory-data.json'],
})

// This is intentionally a Run target: preflight observes host tools and
// sibling checkouts, so caching it as a source-only test would be dishonest.
const preflight = S.Shell.Run({
	bin: S.Runtime.bin,
	args: ['scripts/factory/preflight.mjs', '--mode', 'core'],
	data: [policy, scripts, S.file('//package.json'), S.file('//.nvmrc')],
})

const projectionLint = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/factory/project-factory.mjs'],
	data: [smithersCloudInputs, policy, scripts],
})

const projectionWrite = S.Shell.Diff({
	bin: S.Runtime.bin,
	args: ['scripts/factory/project-factory.mjs', '--write'],
	data: [smithersCloudInputs, policy, scripts],
	changes: ['.smithers/factory.json', '.smithers/home.json'],
})

const trustBoundaryTest = S.Shell.Test({
	command: 'node --test scripts/factory/trust-boundary.test.mjs && node scripts/factory/trust-boundary.mjs',
	data: [policy, smithersCloudInputs, repositoryMetadataInputs, S.file('//WORKSPACE.ts'), scripts],
})

const sandboxAuthTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/sandbox-auth.test.mjs'],
	data: [policy, scripts],
})

const cloudWorkflowsTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/verify-cloud-workflows.test.mjs'],
	data: [smithersCloudInputs, scripts],
})

const wikiAndHistoryTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/factory/wiki-and-history.test.mjs'],
	data: [smithersCloudInputs, scripts],
})

const llmsTxtLint = S.Shell.Test({
	command:
		'node scripts/factory/generate-llms-txt.mjs && node --test scripts/factory/emit-docs-markdown.test.mjs scripts/factory/historical-docs.test.mjs',
	data: [docsLlmsInputs, smithersCloudInputs, scripts],
})

const llmsTxtWrite = S.Shell.Diff({
	bin: S.Runtime.bin,
	args: ['scripts/factory/generate-llms-txt.mjs', '--write'],
	data: [docsLlmsInputs, scripts],
	changes: ['docs/node/public/llms.txt'],
})

const observabilityLint = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/observability-lint.mjs'],
	data: [
		S.file('//scripts/observability-lint.mjs'),
		S.file('//scripts/agent-env.sh'),
		S.file('//scripts/microarch-bench.mjs'),
		S.file('//scripts/devx-tools.test.mjs'),
		S.file('//scripts/factory/sandbox-auth.mjs'),
		S.file('//scripts/factory/project-factory.mjs'),
		S.file('//AGENTS.md'),
		S.file('//CONTRIBUTING.md'),
		S.file('//README.md'),
		declarations,
		S.glob(['//.github/workflows/*.yml', '//.github/workflows/*.yaml']),
		S.file('//evals/validate-suite.mjs'),
		S.file('//evals/suite.jsonl'),
		S.glob(['//evals/checkers/**', '//evals/fixtures/**']),
	],
})

const devxToolsTest = S.Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/devx-tools.test.mjs'],
	data: [
		// The probes load these modules at runtime. NativeRpcError imports the built errors package.
		errors.build,
		S.file('//packages/node/src/NativeRpcError.js'),
		S.file('//packages/node/src/parseRpcResponse.js'),
		S.file('//packages/server/src/internal/extractJsonRpcFrames.js'),
		S.file('//packages/utils/src/decodeHardhatConsoleLog.js'),
		S.file('//scripts/devx-tools.test.mjs'),
		S.file('//scripts/microarch-bench.mjs'),
		S.file('//scripts/agent-env.sh'),
	],
})

const check = S.Suite({
	tests: [
		policyLint,
		queueLint,
		issueIntakeTest,
		changesetCandidateTest,
		historicalRuntimeTest,
		conformanceCorpusTest,
		nativeAddonStampTest,
		labelsTest,
		declarationsTypecheck,
		shellScopeLint,
		repositoryMetadataLint,
		sourceIntegrity,
		contributorDataLint,
		projectionLint,
		trustBoundaryTest,
		sandboxAuthTest,
		cloudWorkflowsTest,
		wikiAndHistoryTest,
		llmsTxtLint,
		observabilityLint,
		devxToolsTest,
	],
})

export const Package = S.Package({
	targets: {
		check,
		cloudWorkflowsTest,
		conventions,
		contributorDataInputs,
		contributorDataLint,
		contributorDataWrite,
		declarations,
		declarationsTypecheck,
		devxToolsTest,
		docsLlmsInputs,
		issueForms,
		issueIntakeTest,
		changesetCandidateTest,
		historicalRuntimeTest,
		conformanceCorpusTest,
		nativeAddonStampTest,
		labelsTest,
		llmsTxtLint,
		llmsTxtWrite,
		observabilityLint,
		policy,
		policyLint,
		preflight,
		projectionLint,
		projectionWrite,
		queue,
		queueLint,
		repositoryMetadataLint,
		repositoryMetadataWrite,
		sandboxAuthTest,
		shellScopeLint,
		smithersCloudInputs,
		sourceIntegrity,
		scripts,
		trustBoundaryTest,
		wikiAndHistoryTest,
	},
})
