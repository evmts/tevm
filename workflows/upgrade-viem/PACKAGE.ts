/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { Package as root } from '../../PACKAGE.js'

// Update the manifests that declare viem, including peer ranges. The
// sandbox needs registry access to refresh pnpm-lock.yaml. Candidate gates
// run the workspace typechecks and tests. After applying the candidate,
// run //:agentLints for snapshotPathsLint to review changed snapshots,
// including successful results that turned into errors.
const upgradeViem = S.Agent.Diff({
	agent: S.Agents.luna,
	prompt: S.file('SKILL.md'),
	payload: {
		version: S.Input.Optional(S.Input.String('Target viem version; defaults to the latest release')),
	},
	data: [S.file('//package.json'), S.file('//pnpm-lock.yaml'), S.file('//pnpm-workspace.yaml')],
	changes: [
		'package.json',
		'*/package.json',
		'*/*/package.json',
		'pnpm-lock.yaml',
		'**/__snapshots__/**',
		'**/__rpc_snapshots__/**',
		'**/*.spec.ts',
		'.changeset/**',
	],
	gates: [root.allTypechecks, root.allTests],
	sandbox: { network: true },
	maxRounds: 3,
})

export const Package = S.Package({
	targets: { upgradeViem },
})
