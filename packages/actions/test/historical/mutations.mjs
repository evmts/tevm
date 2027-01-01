import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const hook = fileURLToPath(new URL('./mutation-hook.mjs', import.meta.url))
const suite = fileURLToPath(new URL('./actions.node.mjs', import.meta.url))
const reasons = {
	keyCase: 'equivalent keys must yield identical candidates',
	eagerKeys: 'an early match must leave the rest of the access list untouched',
	retryTail: 'retry must preserve the entire untraced request',
	retryMethod: 'retry must preserve the entire untraced request',
}
const controls = {
	keyCase: 'deal candidate performance:',
	retryMethod: 'simulation: malformed bundle cardinality',
	retryTail: 'simulation: malformed bundle cardinality',
	eagerKeys: 'deal candidate performance:',
	pad: 'storage: 1024 seeded short words',
	cleanup: 'snapshot: cleanup always runs',
	rawData: 'call: 512 seeded quantity',
	nativeLog: 'exact replay 87b59181: native log partition',
	rollback: 'storage rollback: partial writes',
	probe: 'deal: packed balance negative control',
	gas: 'exact replay 87b59181: all byte truncations',
	awaitTrace: 'trace concurrency: both requests start',
}

function run(mutant) {
	const args = mutant ? ['--import', hook] : []
	const result = spawnSync(process.execPath, [...args, '--test', '--test-reporter=tap', suite], {
		env: { ...process.env, TEVM_ACTIONS_MUTANT: mutant },
		encoding: 'utf8',
		timeout: 60000,
		maxBuffer: 1024 * 1024,
	})
	assert.equal(result.error, undefined)
	assert.equal(result.signal, null)
	assert.doesNotMatch(result.stdout + result.stderr, /Mutation anchor absent|SyntaxError|Select a known/)
	return result
}

for (const name of ['constructor', 'toString', 'unknown']) {
	const result = spawnSync(process.execPath, ['--import', hook, '--eval', ''], {
		env: { ...process.env, TEVM_ACTIONS_MUTANT: name },
		encoding: 'utf8',
		timeout: 10000,
	})
	assert.equal(result.status, 1, `unexpected mutant accepted: ${name}`)
	assert.match(result.stderr, /Error: Select a known TEVM_ACTIONS_MUTANT/)
}

const baseline = run('')
assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr)
for (const [mutant, expected] of Object.entries(controls)) {
	const result = run(mutant)
	assert.equal(result.status, 1, `${mutant}: must be rejected by test assertions`)
	const failures = result.stdout.split('\n').filter((line) => /^not ok \d+ - /.test(line))
	assert.ok(
		failures.some((line) => line.includes(expected)),
		`${mutant}: expected ${expected}, got ${failures}`,
	)
	if (mutant in reasons) {
		const report = result.stdout.split(/^# Subtest: /m).find((part) => part.startsWith(expected))
		assert.ok(report?.includes(reasons[mutant]), `${mutant}: expected assertion "${reasons[mutant]}"`)
	}
	process.stdout.write(`${mutant}: rejected by regression suite\n`)
}
