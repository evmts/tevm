import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('scoped conformance runs prefilled vectors and rejects a partial count', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-scoped-conformance-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const scripts = join(root, 'tevm/scripts')
	const mini = join(root, 'guillotine-mini')
	const corpus = join(root, 'corpus')
	const berlin = join(corpus, 'for_berlin/berlin/eip2930_access_list/acl')
	for (const dir of [scripts, mini, berlin]) mkdirSync(dir, { recursive: true })
	const runner = join(scripts, 'native-conformance.mjs')
	copyFileSync(new URL('./native-conformance.mjs', import.meta.url), runner)
	writeFileSync(join(berlin, 'transaction_intrinsic_gas_cost.json'), JSON.stringify({ vectorA: {}, vectorB: {} }))

	// Mini's default specs build cleans its fixture directory. Only the scoped run may reuse filled vectors.
	writeFileSync(
		join(root, 'zig'),
		`#!/bin/sh
if [ "$*" = "build specs -Dspecs-use-existing=true" ]; then
  test -f "execution-specs/tests/eest/static/state_tests/$TEST_FILTER/transaction_intrinsic_gas_cost.json" || exit 2
  printf '{"success":true,"passed":%s}\\n' "$COUNT"
elif [ "$*" != "build specs -Doptimize=ReleaseSafe" ] || [ -n "$TEST_FILTER" ]; then
  echo "unexpected Zig arguments: $*" >&2
  exit 3
elif [ "$UV_PYTHON" != "3.12.16" ] || [ "$UV_LOCKED" != "true" ]; then
  echo "fixture generation needs the pinned Python and locked dependencies" >&2
  exit 4
fi
`,
		{ mode: 0o755 },
	)
	const run = (target, count) =>
		spawnSync(process.execPath, [runner, target], {
			encoding: 'utf8',
			env: {
				...process.env,
				PATH: `${root}:${process.env.PATH}`,
				TEVM_EXECUTION_SPEC_TESTS_FIXTURES: corpus,
				TEST_FILTER: '',
				UV_PYTHON: '3.13',
				UV_LOCKED: 'false',
				COUNT: count,
			},
		})
	const target = 'specs-berlin-intrinsic-gas-cost'
	const success = run(target, '2')
	assert.equal(success.status, 0, success.stderr)
	const partial = run(target, '1')
	assert.equal(partial.status, 1)
	assert.match(partial.stderr, /Expected 2 passing EEST vectors/)
	assert.deepEqual(readdirSync(join(mini, 'execution-specs/tests/eest/static/state_tests')), [])
	const full = run('specs', '0')
	assert.equal(full.status, 0, full.stderr)
})

test('the full blockchain gate rejects missing, partial and substituted results', async () => {
	const { checkBlockchainReport } = await import('./factory/blockchain-replay.mjs')
	assert.throws(() => checkBlockchainReport(''), /Missing Mini/)
	const report = {
		success: true,
		todo: 0,
		total: 1,
		passed: 1,
		failed: 0,
		skipped: 0,
		tests: [{ status: 'passed', name: 'x' }],
	}
	assert.throws(() => checkBlockchainReport(JSON.stringify(report)), /1404 active/)
	const tests = Array.from({ length: 1488 }, (_, i) => ({ status: i < 1404 ? 'passed' : 'skipped', name: String(i) }))
	const substituted = { ...report, tests, total: 1488, passed: 1404, skipped: 84 }
	assert.throws(() => checkBlockchainReport(JSON.stringify(substituted)), /1404 active/)
})

test('the replay adapter refuses an unrelated Mini checkout before staging files', async (t) => {
	const { runBlockchainReplay } = await import('./factory/blockchain-replay.mjs')
	const root = mkdtempSync(join(tmpdir(), 'tevm-pin-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root }).status, 0)
	git('init', '-q')
	git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-qm', 'fixture')
	assert.throws(() => runBlockchainReplay(root), /Update the Mini blockchain replay/)
	assert.deepEqual(readdirSync(root), ['.git'])
})
