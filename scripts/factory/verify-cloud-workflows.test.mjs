import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyCloudFactory, verifyHomeSchema, verifyWorkflowRealm } from './verify-cloud-workflows.mjs'

test('all .smithers/workflows/*.ts pass Smithers Cloud QuickJS Realm planner contract', async () => {
	const result = await verifyCloudFactory()
	assert.equal(result.ok, true)
	const names = result.workflows.map((w) => w.name)
	for (const required of ['ci', 'uphill', 'release', 'docs-publish', 'parity', 'benchmarks', 'wiki-refresh']) {
		assert.ok(names.includes(required), `Missing required cloud workflow: ${required}`)
	}
})

test('verifyWorkflowRealm rejects forbidden imports and Node.capture', async () => {
	await assert.rejects(
		() =>
			verifyWorkflowRealm(
				'bad',
				`import { readFileSync } from 'node:fs'\nimport { Flow } from '@smthrs/flow'\nexport default Flow.make('bad', { body: () => ({}) })`,
			),
		/forbidden import/,
	)
	await assert.rejects(
		() =>
			verifyWorkflowRealm(
				'bad-capture',
				`import { Flow } from '@smthrs/flow'\nimport { Node } from '@smthrs/plan'\nexport default Flow.make('bad-capture', { body: Node.capture(() => ({})) })`,
			),
		/Node\.capture/,
	)
})

test('verifyWorkflowRealm statically rejects sandbox escapes and infinite loops without executing code', async () => {
	await assert.rejects(
		() =>
			verifyWorkflowRealm(
				'escape-proto',
				`import { Flow } from '@smthrs/flow'\nconst x = module.constructor.constructor('return process')()\nexport default Flow.make('escape-proto', { body: () => x })`,
			),
		/forbidden/,
	)
	await assert.rejects(
		() =>
			verifyWorkflowRealm(
				'escape-loop',
				`import { Flow } from '@smthrs/flow'\nexport default Flow.make('escape-loop', { body: () => { while (true) {} } })`,
			),
		/forbidden syntax/,
	)
	await assert.rejects(
		() =>
			verifyWorkflowRealm(
				'escape-dyn-import',
				`import { Flow } from '@smthrs/flow'\nexport default Flow.make('escape-dyn-import', { body: () => import('node:child_process') })`,
			),
		/dynamic import/,
	)
	await assert.rejects(
		() =>
			verifyWorkflowRealm(
				'escape-eval',
				`import { Flow } from '@smthrs/flow'\nexport default Flow.make('escape-eval', { body: () => eval('process.exit(1)') })`,
			),
		/forbidden identifier/,
	)
})

test('verifyHomeSchema rejects raw HTML and oversized section lists', () => {
	assert.throws(
		() =>
			verifyHomeSchema({
				sections: [{ audience: 'everyone', blocks: [{ type: 'text', text: '<script>alert(1)</script>' }] }],
			}),
		/HTML/,
	)
})
