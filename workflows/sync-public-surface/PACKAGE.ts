/// <reference path="../../smithers.d.ts" />
const S = Smithers

import { Package as root } from '../../PACKAGE.js'

// Public symbols are deliberately explicit and therefore easy to omit from a
// recursive barrel, facade, guide, or generated reference page. This codegen
// lane repairs only that fan-out for an already-defined symbol; it cannot
// rewrite the implementation that owns the symbol.
const syncPublicSurface = S.Agent.Diff({
	agent: S.Agents.luna,
	prompt: S.file('SKILL.md'),
	payload: {
		package: S.Input.String('Owning package directory, e.g. packages/actions'),
		symbol: S.Input.String('Already-defined exported symbol to synchronize'),
		intent: S.Input.Optional(
			S.Input.String('Why the symbol is public and which contributor-facing guide should mention it'),
		),
	},
	data: [root.publicSurface, S.file('//CLAUDE.md'), S.file('//factory/pr-history.md')],
	changes: [
		'packages/**/src/**/index.js',
		'packages/**/src/**/index.ts',
		'extensions/**/src/**/index.js',
		'extensions/**/src/**/index.ts',
		'cli/src/**/index.js',
		'cli/src/**/index.ts',
		'tevm/**/index.ts',
		'tevm/**/index.js',
		'tevm/**/index.cjs',
		'tevm/**/index.js.map',
		'tevm/**/index.cjs.map',
		'tevm/**/index.d.ts',
		'tevm/**/index.d.cts',
		'tevm/jsr.json',
		'packages/**/docs/**',
		'extensions/**/docs/**',
		'tevm/docs/**',
		'docs/node/src/content/docs/**',
		'sites/core/pages/**',
		'.changeset/**',
	],
	gates: [root.facadeCandidateCheck, root.allTypes, root.allDocs, root.allPackageLints, root.changesetCandidateCheck],
	maxRounds: 3,
})

export const Package = S.Package({ targets: { syncPublicSurface } })
