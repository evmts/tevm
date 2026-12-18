import assert from 'node:assert/strict'
import { test } from 'node:test'
import { auditTrustBoundary, auditWorkflowContent } from './trust-boundary.mjs'

test('repository satisfies root-input-tracing trust boundary and cache-poisoning invariants', async () => {
	const report = await auditTrustBoundary()
	assert.equal(report.ok, true, `Unexpected findings: ${report.findings.join('; ')}`)
	assert.ok(report.checkedWorkflows >= 10)
	assert.ok(report.trace.some((row) => row.surface === 'WORKSPACE.ts remote cache' && row.ok))
	assert.ok(report.trace.some((row) => row.surface === 'factory/policy.json trust contract' && row.ok))
})

test('rejects unprotected sibling job even when another job declares a protected environment', () => {
	const yaml = `
name: multi-job-bypass
on:
  pull_request:
jobs:
  protected-job:
    runs-on: ubuntu-latest
    environment: docs-deploy
    steps:
      - run: echo ok
  leaking-job:
    runs-on: ubuntu-latest
    steps:
      - run: echo \${{ secrets.NPM_TOKEN }}
`
	const result = auditWorkflowContent('bypass.yml', yaml)
	assert.equal(result.ok, false)
	assert.equal(result.violatingJobs.length, 1)
	assert.equal(result.violatingJobs[0].id, 'leaking-job')
	assert.deepEqual(result.violatingJobs[0].leaks, ['NPM_TOKEN'])
})

test('rejects commented environment spoof, bracket syntax, toJSON(secrets), secrets: inherit, and issue_comment/workflow_run leaks', () => {
	const commentSpoof = `
on:
  pull_request_target:
jobs:
  sneaky:
    # environment: npm-release
    runs-on: ubuntu-latest
    steps:
      - run: echo "\${{ secrets['SMITHERS_CACHE_WRITE_TOKEN'] }}"
`
	assert.equal(auditWorkflowContent('comment.yml', commentSpoof).ok, false)

	const toJsonLeak = `
on:
  issue_comment:
    types: [created]
jobs:
  dump:
    runs-on: ubuntu-latest
    steps:
      - run: echo "\${{ toJSON(secrets) }}"
`
	assert.equal(auditWorkflowContent('tojson.yml', toJsonLeak).ok, false)

	const inheritLeak = `
on:
  workflow_run:
    workflows: [ci]
jobs:
  call-reusable:
    uses: ./.github/workflows/sub.yml
    secrets: inherit
`
	assert.equal(auditWorkflowContent('inherit.yml', inheritLeak).ok, false)

	const safeProtected = `
on:
  pull_request:
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: docs-deploy
    steps:
      - run: echo "\${{ secrets.VERCEL_TOKEN }}"
`
	assert.equal(auditWorkflowContent('safe.yml', safeProtected).ok, true)
})
