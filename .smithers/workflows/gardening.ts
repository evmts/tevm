import { Flow } from '@smthrs/flow'
import { Node } from '@smthrs/plan'
import { CiJob } from '@smthrs/sandbox'
import { Schema } from 'effect'

const promptCheck = CiJob.make('gardening-prompt', {
	steps: [
		{
			name: 'verify-prompt',
			run: 'test -s .smithers/prompts/gardening.md && head -n 5 .smithers/prompts/gardening.md',
		},
		{
			name: 'verify-factory-projection',
			run: 'node scripts/factory/project-factory.mjs && node --test scripts/factory/verify-cloud-workflows.test.mjs',
		},
	],
})

const docsAndPolicy = CiJob.make('docs-wiki-policy', {
	steps: [
		{
			name: 'verify-policy-and-trust',
			run: 'node scripts/factory/check-policy.mjs && node scripts/factory/contributor-data.mjs && node scripts/factory/trust-boundary.mjs && node --test scripts/factory/trust-boundary.test.mjs',
		},
		{
			name: 'verify-wiki-history-and-llms',
			run: 'node --test scripts/factory/wiki-and-history.test.mjs && node scripts/factory/generate-llms-txt.mjs && node --test scripts/factory/emit-docs-markdown.test.mjs',
		},
	],
})

export default Flow.make('gardening', {
	description:
		'Daily repository gardening for evmts/tevm: prompt integrity, factory projection parity, policy/trust checks, wiki/mythical history, and llms.txt freshness.',
	capabilities: ['sandbox:job'],
	modelInvocable: true,
	payload: {
		run: Schema.String,
		repo: Schema.String,
		sha: Schema.String,
		ref: Schema.String,
		event: Schema.String,
	},
	success: Schema.Struct({
		promptCheck: CiJob.Result,
		docsAndPolicy: CiJob.Result,
	}),
	body: () =>
		Node.all({
			promptCheck: promptCheck.call(),
			docsAndPolicy: docsAndPolicy.call(),
		}),
})
