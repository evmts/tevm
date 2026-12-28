/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { scopedShell } from '../../factory/scoped-shell.js'

const Shell = scopedShell('configs/tsconfig')

const packageJson = S.file('package.json')

// The published preset. The manifest's files allowlist is exactly this.
const srcs = S.Filegroup({
	srcs: S.glob(['base.json']),
})

const test = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run', 'preset.spec.ts'],
	data: [srcs, packageJson, S.file('preset.spec.ts'), S.file('README.md')],
})

const pack = S.Npm.Pack({
	manifest: packageJson,
	data: [srcs],
})

const packageLint = Shell.Test({
	command: 'pnpm exec publint --strict . && pnpm exec attw --pack .',
	data: [pack],
})

export const Package = S.Package({
	targets: { pack, packageLint, srcs, test },
})
