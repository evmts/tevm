/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { scopedShell } from '../../factory/scoped-shell.js'

const Shell = scopedShell('sites/shared')

// The shared package exports its source directly to sites/core.
const srcs = S.Filegroup({
	srcs: S.glob(['src/**']),
})

const tests = S.Filegroup({
	srcs: S.glob(['test/**']),
})

const test = Shell.Test({
	bin: S.NodeModule.Bin('vitest'),
	args: ['run'],
	data: [srcs, tests, S.file('package.json')],
})

export const Package = S.Package({
	targets: { srcs, test },
})
