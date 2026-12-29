/// <reference path="../smithers.d.ts" />
/** biome-ignore-all lint/suspicious/noTemplateCurlyInString: GitHub Actions expressions are literal `${{ }}` text. */
const S = Smithers

import { Package as root } from '../PACKAGE.js'
import '../test/PACKAGE.js'
import '../tevm/PACKAGE.js'

// Sibling workspaces must exist before pnpm resolves workspace dependencies.
// Raw steps keep that ordering explicit while the pinned Flows renderer still
// owns every workflow file and the shared toolchain setup action.
type Steps = NonNullable<Parameters<typeof S.Github.Workflow>[0]['steps']>
const nativeSetup = (ref?: string): Steps => [
	{ uses: 'actions/checkout@v5', with: { 'fetch-depth': '0', ...(ref ? { ref } : {}) } },
	{ name: 'Checkout pinned native sources', run: 'node scripts/factory/checkout-native.mjs' },
	{ uses: './.github/actions/setup' },
]
const nativeSteps = (command: string): Steps => [...nativeSetup(), { run: command }]
const releaseSteps = (prerelease: boolean): Steps => [
	...nativeSetup(),
	{
		name: 'Create version PR or publish approved packages',
		if: prerelease ? "hashFiles('.changeset/pre.json') != ''" : "hashFiles('.changeset/pre.json') == ''",
		uses: 'changesets/action@v1',
		with: { version: 'pnpm release:version', publish: 'pnpm release:publish' },
		env: {
			GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
			NPM_TOKEN: '${{ secrets.NPM_TOKEN }}',
			NODE_AUTH_TOKEN: '${{ secrets.NPM_TOKEN }}',
			NPM_CONFIG_PROVENANCE: 'true',
		},
	},
]
const rpcEnvironment = {
	TEVM_RPC_URLS_MAINNET: '${{ secrets.TEVM_RPC_URLS_MAINNET }}',
	TEVM_RPC_URLS_OPTIMISM: '${{ secrets.TEVM_RPC_URLS_OPTIMISM }}',
	TEVM_TEST_ALCHEMY_KEY: '${{ secrets.TEVM_TEST_ALCHEMY_KEY }}',
}

// The workflow files are emitted from the graph, not hand-written: each
// Workflow maps triggers to targets and the renderer writes the actions
// boilerplate from the WORKSPACE.ts layers: pnpm and node from the package
// manager and runtime declarations, rustup from the Rust layer, bun and
// foundry from the mise layer (mise.toml), and the vendored submodules from
// //:vendor. The composite action it renders is .github/actions/setup, and
// `pnpm install` builds vendor/flows through the postinstall script. Every
// secret a job's targets declare becomes that job's env. Check mode fails on
// drift; --write regenerates.
const setup = S.Github.Setup({
	cacheUrl: S.Secret('SMITHERS_CACHE_URL'),
	cacheToken: S.Secret('SMITHERS_CACHE_TOKEN'),
})

// ci.yml as one pipeline over //:ci. Its twelve sequential steps exist
// upstream because nx run-many is one process; here an unchanged target is a
// cache hit and the steps become graph structure. `affected` stays off: the
// CLI at the pinned Flows revision does not parse --affected-base yet.
// //:changesetCheck diffs against origin/main, so the job checks out full
// history.
const ci = S.Github.Workflow({
	name: 'ci',
	on: {
		push: { branches: ['main'] },
		pullRequest: true,
		workflowDispatch: true,
	},
	concurrency: { group: 'ci-${{ github.ref }}', cancelInProgress: 'pull_request' },
	setup,
	fullHistory: true,
	env: rpcEnvironment,
	steps: [
		...nativeSetup(),
		// SAFETY.md must list every boundary site in the shipped sources. Standard library only.
		{ name: 'Safety audit drift', run: 'python3 scripts/check-safety-audit.py' },
		{ run: 'pnpm exec smthrs target //:ci' },
		{ name: 'Build Node documentation', run: 'pnpm --filter @tevm/node-docs build:app' },
	],
})

// The packages the Lean differential suites, the fuzz campaign, and the benchmark import.
const buildVerifiedPackages =
	'pnpm exec nx run-many --target=build:dist --projects=@tevm/node,@tevm/actions,@tevm/memory-client'
const proverSetup: Steps = [
	...nativeSetup(),
	{ name: 'Install Lean and Z3', run: 'bash scripts/verify/install-provers.sh' },
]

// Formal verification gates: the SAFETY.md drift linter, the pinned SMT suite, zero-warning
// Lean builds with the axiom audit, the Lean differential suites, and the parity-gated benchmark.
const verify = S.Github.Workflow({
	name: 'verify',
	on: {
		push: { branches: ['main'] },
		pullRequest: true,
		workflowDispatch: true,
	},
	permissions: { contents: 'read' },
	concurrency: { group: 'verify-${{ github.ref }}', cancelInProgress: 'pull_request' },
	setup,
	steps: [
		...proverSetup,
		{ name: 'Safety audit, SMT suite, Lean proofs', run: 'bash scripts/verify/run-gates.sh safety smt lean' },
		{ name: 'Build verified packages', run: buildVerifiedPackages },
		{ name: 'Lean differential suites', run: 'bash scripts/verify/run-gates.sh lean-fuzz' },
		{ name: 'Benchmark parity gate', run: 'bash scripts/verify/run-gates.sh bench' },
	],
})

// Multi-seed stateful differential and adversarial campaign. Pull requests run two seeds;
// the nightly schedule runs eight.
const fuzz = S.Github.Workflow({
	name: 'fuzz',
	on: {
		schedule: ['0 5 * * *'],
		pullRequest: true,
		workflowDispatch: true,
	},
	permissions: { contents: 'read' },
	concurrency: { group: 'fuzz-${{ github.ref }}', cancelInProgress: 'pull_request' },
	setup,
	steps: [
		...proverSetup,
		{ name: 'Build verified packages', run: buildVerifiedPackages },
		{
			name: 'Fuzz campaign',
			run: 'bash scripts/verify/run-gates.sh fuzz',
			env: { TEVM_CAMPAIGN_SEEDS: "${{ github.event_name == 'pull_request' && '1,2' || '1,2,3,4,5,6,7,8' }}" },
		},
	],
})

// release.yml: the changesets release train on main and v1. changesets/action
// opens the Version Packages PR when changesets are pending and publishes when
// the PR has merged; //:version and //:publish are those two halves. While
// `.changeset/pre.json` exists, prerelease.yml handles main and release.yml
// cleanly no-ops until prerelease mode exits.
// The retired 1.x workspace cannot be rebuilt by Changesets on main. Use the
// same trusted publisher and deployment reviewers for its two tested archives.
const maintenance = "github.event_name == 'workflow_dispatch' && inputs.npm_1x"
const release = S.Github.Workflow({
	name: 'release',
	on: {
		push: { branches: ['main', 'v1'] },
		workflowDispatch: {
			inputs: {
				npm_1x: {
					description: 'Publish only the reviewed Tevm 1.0.0-next.150 archives from main',
					type: 'boolean',
					default: false,
				},
			},
		},
	},
	concurrency: { group: "release-${{ inputs.npm_1x && 'npm-1x' || github.ref }}", cancelInProgress: false },
	environment: 'npm-release',
	permissions: { contents: 'write', pullRequests: 'write', idToken: 'write' },
	setup,
	env: {
		TEVM_RPC_URLS_MAINNET: "${{ !inputs.npm_1x && secrets.TEVM_RPC_URLS_MAINNET || '' }}",
		TEVM_RPC_URLS_OPTIMISM: "${{ !inputs.npm_1x && secrets.TEVM_RPC_URLS_OPTIMISM || '' }}",
		TEVM_TEST_ALCHEMY_KEY: "${{ !inputs.npm_1x && secrets.TEVM_TEST_ALCHEMY_KEY || '' }}",
	},
	steps: [
		...releaseSteps(false).map((step) => ({
			...step,
			if: step.if ? `inputs.npm_1x != true && (${step.if})` : '${{ !inputs.npm_1x }}',
		})),
		{ if: maintenance, uses: 'actions/checkout@v5', with: { 'persist-credentials': 'false' } },
		{
			if: maintenance,
			uses: 'actions/setup-node@v5',
			with: { 'node-version-file': '.nvmrc', 'package-manager-cache': 'false' },
		},
		{
			name: 'Publish only the verified 1.x archives with npm trusted publishing',
			if: maintenance,
			run: 'node scripts/factory/publish-npm-1x.mjs',
			env: { GH_TOKEN: '${{ github.token }}' },
		},
	],
})

// docs-publish.yml: automatically builds and publishes docs, llms.txt, the
// personalized Factory Portal, and the Uphill Lighthouse report whenever a
// trusted merge lands on main (from Smithers Cloud or direct push).
const docsPublish = S.Github.Workflow({
	name: 'docs-publish',
	on: {
		push: { branches: ['main'] },
		workflowDispatch: true,
	},
	concurrency: { group: 'docs-publish-${{ github.ref }}', cancelInProgress: false },
	environment: 'docs-deploy',
	permissions: { contents: 'read', idToken: 'write' },
	setup,
	steps: [
		...nativeSetup(),
		{ name: 'Verify llms.txt index', run: 'node scripts/factory/generate-llms-txt.mjs' },
		{ name: 'Build Node documentation', run: 'pnpm --filter @tevm/node-docs build:app' },
		{ name: 'Build and check Factory Portal', run: 'pnpm exec smthrs target //sites/contributor:check' },
		{
			name: 'Publish verified documentation bundles',
			run: 'node scripts/factory/publish-docs.mjs',
			env: {
				VERCEL_TOKEN: '${{ secrets.VERCEL_TOKEN }}',
				VERCEL_ORG_ID: '${{ secrets.VERCEL_ORG_ID }}',
				VERCEL_PROJECT_ID: '${{ secrets.VERCEL_PROJECT_ID }}',
				CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
				CLOUDFLARE_ACCOUNT_ID: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}',
				CF_PAGES_FACTORY_PROJECT: '${{ vars.CF_PAGES_FACTORY_PROJECT }}',
			},
		},
	],
})

// Main uses the same approval environment as the stable release train.
const prerelease = S.Github.Workflow({
	name: 'prerelease',
	on: { push: { branches: ['main'] } },
	concurrency: { group: 'prerelease-${{ github.ref }}', cancelInProgress: false },
	environment: 'npm-release',
	permissions: { contents: 'write', pullRequests: 'write', idToken: 'write' },
	setup,
	env: rpcEnvironment,
	steps: releaseSteps(true),
})

// Request a reviewed prerelease exit against the selected release branch.
const prereleaseExit = S.Github.Workflow({
	name: 'prerelease-exit',
	on: {
		workflowDispatch: {
			inputs: {
				branch: {
					description: 'Exit prerelease mode on release branch',
					required: true,
					default: 'main',
					type: 'string',
				},
			},
		},
	},
	permissions: { contents: 'write', pullRequests: 'write' },
	setup,
	steps: [
		...nativeSetup('${{ inputs.branch }}'),
		{ name: 'Verify native dependency on npm', run: 'pnpm release:verify --skip-dist-check --check-registry' },
		{ name: 'Test the published native RPC interface', run: 'node scripts/verify-published-zevm.mjs' },
		{ run: 'pnpm exec smthrs target //:prereleaseExit --write' },
		{
			name: 'Open prerelease exit for review',
			uses: 'peter-evans/create-pull-request@v7',
			with: {
				base: '${{ inputs.branch }}',
				branch: 'automation/prerelease-exit-${{ github.run_id }}',
				'add-paths': '.changeset/pre.json',
				title: 'Exit Changesets prerelease mode',
				'commit-message': 'chore: exit prerelease mode',
			},
		},
	],
})

// snapshot.yml: dispatch-only snapshot publish.
const snapshot = S.Github.Workflow({
	name: 'snapshot',
	on: { workflowDispatch: true },
	concurrency: { group: 'snapshot-${{ github.ref }}', cancelInProgress: false },
	environment: 'npm-release',
	setup,
	permissions: { contents: 'read', idToken: 'write' },
	env: rpcEnvironment,
	steps: [
		...nativeSetup(),
		{
			run: 'pnpm exec smthrs target //:snapshot',
			env: {
				NPM_TOKEN: '${{ secrets.NPM_TOKEN }}',
				NODE_AUTH_TOKEN: '${{ secrets.NPM_TOKEN }}',
				GITHUB_TOKEN: '${{ secrets.GITHUB_TOKEN }}',
				NPM_CONFIG_PROVENANCE: 'true',
			},
		},
	],
})

// jsr-publish.yml: dispatch with a dry-run switch. //tevm:publishJsr carries
// the OIDC auth; the dry-run input maps to its `dryRun` flag.
const jsrPublish = S.Github.Workflow({
	name: 'jsr-publish',
	on: {
		workflowDispatch: {
			inputs: {
				dry_run: {
					description: 'Run in dry-run mode without publishing',
					required: true,
					default: false,
					type: 'boolean',
				},
			},
		},
	},
	permissions: { contents: 'read', idToken: 'write' },
	setup,
	steps: [
		...nativeSetup(),
		{ if: '${{ inputs.dry_run }}', run: 'pnpm exec smthrs target //tevm:publishJsrDryRun' },
		{ if: '${{ !inputs.dry_run }}', run: 'pnpm exec smthrs target //tevm:publishJsr' },
	],
})

// parity-suites.yml: the three parity jobs (RPC fast subset, bounded
// conformance, hive smoke) on every PR; //:nightlyConformance keeps the
// unbounded corpus run on its Cron, where hours are acceptable. Artifact upload is still retained in
// the checked-in workflow because package-mode Workflow does not expose an
// artifact declaration yet.
const paritySuites = S.Github.Workflow({
	name: 'parity-suites',
	on: { pullRequest: true, workflowDispatch: true },
	setup,
	env: rpcEnvironment,
	steps: nativeSteps(
		'pnpm exec smthrs target //test:parityFast && pnpm exec smthrs target //test:conformanceFast && pnpm exec smthrs target //test:hiveSmoke',
	),
})

// Install in fresh directories outside the checkout, without workspace links,
// registry credentials or the project's frozen lockfile.
const registryConsumers = S.Github.Workflow({
	name: 'registry-consumers',
	on: { schedule: ['17 6 * * *'], workflowDispatch: true },
	permissions: { contents: 'read' },
	setup,
	steps: [
		{ uses: 'actions/checkout@v5', with: { 'persist-credentials': 'false' } },
		{ uses: 'actions/setup-node@v5', with: { 'node-version-file': '.nvmrc', 'package-manager-cache': 'false' } },
		{
			run: 'npm install --prefix "$RUNNER_TEMP/tools" --ignore-scripts --no-audit --no-fund pnpm@10.33.4 @yarnpkg/cli-dist@4.19.0',
		},
		{ run: 'node --test scripts/factory/registry-consumers.test.mjs' },
		{ run: 'PATH="$RUNNER_TEMP/tools/node_modules/.bin:$PATH" node scripts/factory/registry-consumers.mjs monitor' },
		{
			if: 'always()',
			uses: 'actions/upload-artifact@v4',
			with: { name: 'registry-consumers', path: 'registry-consumers.json', 'if-no-files-found': 'warn' },
		},
	],
})

// Run the offline tests behind the onboarding pages, then fail when a mapped
// test in .smithers/doc-tests.json changes without its page.
const documentation = S.Github.Workflow({
	name: 'documentation',
	on: { push: { branches: ['main'] }, pullRequest: true },
	permissions: { contents: 'read' },
	concurrency: { group: 'documentation-${{ github.ref }}', cancelInProgress: 'pull_request' },
	setup,
	steps: [
		{ uses: 'actions/checkout@v5', with: { 'fetch-depth': '0', 'persist-credentials': 'false' } },
		// pnpm is not installed here, so setup-node must not look for its cache.
		{ uses: 'actions/setup-node@v5', with: { 'node-version-file': '.nvmrc', 'package-manager-cache': 'false' } },
		{ run: 'node --test scripts/verify-npm-quickstart.test.mjs scripts/factory/registry-consumers.test.mjs' },
		{
			uses: 'smithersai/action/docs/native@9ffe28243c293febcd2731bfdc5abe06d56b2dc0',
			with: { base: '${{ github.event.pull_request.base.sha || github.event.before }}' },
		},
	],
})

// Native sibling sources must exist before the shared pnpm installation.
const nightlyConformance = S.Github.Workflow({
	name: 'cron-nightlyConformance',
	on: { schedule: ['0 3 * * *'], workflowDispatch: true },
	permissions: { contents: 'read' },
	setup,
	steps: nativeSteps('pnpm exec smthrs target //test:nightlyConformance'),
})

// Run the independent Smithers review pool on pull requests.
const review = S.Github.Workflow({
	name: 'review',
	on: { pullRequest: true },
	permissions: { contents: 'read' },
	concurrency: { group: 'review-${{ github.ref }}', cancelInProgress: true },
	setup,
	steps: nativeSteps('pnpm exec smthrs target //:prReview'),
})

// benchmarks.yml: incremental Smithers performance benchmarks on every PR and
// push to main. Unchanged packages hit the remote cache in milliseconds so only
// packages affected by a change re-execute, and the summary appends to the job
// step summary.
const benchmarks = S.Github.Workflow({
	name: 'benchmarks',
	on: {
		push: { branches: ['main'] },
		pullRequest: true,
		workflowDispatch: true,
	},
	concurrency: { group: 'benchmarks-${{ github.ref }}', cancelInProgress: 'pull_request' },
	setup,
	steps: nativeSteps('pnpm exec smthrs target //:bench'),
})

// Keep the mention bot and scheduled maintenance separate from PR review.
// Factory intake and settlement use an approval and artifact boundary
// the current renderer cannot express.
// The pinned renderer interpolates cache inputs directly into a shell program.
// Use its graph renderer with a local composite-action adapter until upstream
// supports step env and a separate setup-node version file.
const github = S.Generate({
	bin: S.Runtime.bin,
	args: [
		'scripts/factory/render-github.mjs',
		'workflows/claude.yml',
		'workflows/claude-auto-update.yml',
		'workflows/factory-configure.yml',
		'workflows/factory-intake.yml',
		'workflows/factory-issue.yml',
		'workflows/uphill.yml',
	],
	data: [
		S.file('//scripts/factory/render-github.mjs'),
		S.file('//WORKSPACE.ts'),
		S.Filegroup({ srcs: [S.glob('//**/PACKAGE.ts', { exclude: ['**/node_modules/**', '**/vendor/**'] })] }),
	],
	changes: ['workflows/**', 'actions/setup/**'],
})

// Opening a PR is outward. The gate is the same pre-push suite the git hook
// runs.
const pr = S.Github.Pr({
	gates: [root.prePush],
	secrets: [S.Secret('GITHUB_TOKEN')],
	sandbox: { network: true },
	approval: 'required',
})

export const Package = S.Package({
	targets: {
		benchmarks,
		ci,
		docsPublish,
		documentation,
		fuzz,
		github,
		jsrPublish,
		paritySuites,
		registryConsumers,
		nightlyConformance,
		pr,
		prerelease,
		prereleaseExit,
		release,
		review,
		snapshot,
		verify,
	},
})
