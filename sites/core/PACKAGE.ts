/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { scopedShell } from '../../factory/scoped-shell.js'
import { Package as shared } from '../shared/PACKAGE.js'

const Shell = scopedShell('sites/core')

// The tevm.sh docs site (vocs). It depends on @tevm/docs-shared for its
// config, site links, and styles. The examples use the local tevm facade.
const packageJson = S.file('package.json')
const vocsConfig = S.file('vocs.config.ts')

const srcs = S.Filegroup({
	srcs: S.glob(['pages/**', 'components/**', 'styles.css']),
})

const scripts = S.Filegroup({
	srcs: S.glob(['scripts/**']),
})

const build = Shell.Build({
	bin: S.NodeModule.Bin('vocs'),
	args: ['build'],
	data: [srcs, shared.srcs, vocsConfig, packageJson],
	outDirs: ['dist'],
})

const dev = Shell.Serve({
	bin: S.NodeModule.Bin('vocs'),
	args: ['dev'],
	data: [srcs, shared.srcs, vocsConfig],
	readiness: { port: 5173 },
})

const preview = Shell.Serve({
	bin: S.NodeModule.Bin('vocs'),
	args: ['preview'],
	data: [build],
	readiness: { port: 4173 },
})

// Check the theme and sample runner offline, including missing fork configuration.
const test = Shell.Test({
	bin: S.Runtime.bin,
	args: ['--test', 'scripts/styles.test.mjs', 'scripts/verify-samples.test.mjs'],
	data: [
		scripts,
		S.file('styles.css'),
		S.file('pages/guides/forking.mdx'),
		packageJson,
		S.file('//packages/errors/package.json'),
		S.Filegroup({ srcs: S.glob(['//packages/errors/src/**/*.js']) }),
	],
})

const verifySamplesLocal = Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/verify-samples.mjs', '--local'],
	data: [srcs, scripts, packageJson],
})

// The full check requires upstream RPC access for the pinned fork sample.
// verify:samples runs the TypeScript fences in pages/ against the site's
// workspace:* dependency. The runner checks the resolved path so a registry
// copy with the same version cannot stand in for the local facade.
const verifySamples = Shell.Test({
	bin: S.Runtime.bin,
	args: ['scripts/verify-samples.mjs'],
	// The executor filters the host environment. Only use a public URL in the plan.
	env: { MAINNET_RPC_URL: 'https://eth.drpc.org' },
	sandbox: { network: true },
	data: [srcs, scripts, packageJson],
})

// The `verify` script: samples, then the build.
const verify = S.Suite({
	tests: [verifySamples, build],
})

// The site ships through Vercel. Package-mode Flows does not currently wrap
// the Vercel CLI, so keep the action explicit and approval-gated.
const deploy = Shell.Run({
	command: 'pnpm dlx vercel deploy --prod --token "$VERCEL_TOKEN"',
	data: [build],
	gates: [verifySamples],
	secrets: [S.Secret('VERCEL_TOKEN')],
	sandbox: 'none',
	approval: 'required',
})

const clean = S.Clean({
	targets: [build],
	paths: ['dist'],
})

export const Package = S.Package({
	targets: { build, clean, deploy, dev, preview, srcs, test, verify, verifySamples, verifySamplesLocal },
})
