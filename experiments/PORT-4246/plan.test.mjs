// usage: TYPESCRIPT=<path to typescript> node --test plan.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { encode } from './build-index.mjs'
import { buildGraph, gitBlob } from './graph.mjs'
import { decode, parseDiff, plan } from './plan.mjs'

const files = {
	'packages/a/package.json': '{"name":"@x/a","scripts":{"build:dist":"","typecheck":"","lint:check":""}}',
	'packages/a/PACKAGE.ts': 'const test = Shell.Test({})',
	'packages/a/src/index.js':
		"export { one } from './one.js'\nexport { two } from './two.js'\nexport { table } from './eager.js'\n",
	'packages/a/src/one.js':
		'/**\n * Doc.\n */\nexport const one = () => {\n\treturn 1\n}\n\nexport const lonely = () => 2\n',
	'packages/a/src/two.js': 'export const two = () => 2\n',
	'packages/a/src/eager.js': 'const make = () => 3\nexport const table = make()\n',
	'packages/a/src/one.spec.js': "import { one } from './one.js'\none()\n",
	'packages/b/package.json':
		'{"name":"@x/b","dependencies":{"@x/a":"workspace:^"},"scripts":{"typecheck":"","lint:check":""}}',
	'packages/b/src/index.js':
		"import * as a from '@x/a'\nexport const useOne = () => a.one()\nexport const other = () => 0\n",
	'packages/b/src/one.spec.js': "import { useOne } from './index.js'\nuseOne()\n",
	'packages/b/src/other.spec.js': "import { other } from './index.js'\nother()\n",
	'packages/b/src/dynamic.spec.js': "const m = await import('@x/a')\nm.two()\n",
	'packages/b/src/spawn.spec.js': "import { fork } from 'node:child_process'\nfork('x')\n",
	'packages/b/src/path.spec.js': "const u = new URL('../../a/src/two.js', import.meta.url)\nu\n",
}
const root = mkdtempSync(join(tmpdir(), 'port-4246-'))
for (const [path, body] of Object.entries(files)) {
	mkdirSync(dirname(join(root, path)), { recursive: true })
	writeFileSync(join(root, path), body)
}
const index = encode(buildGraph(root, process.env.TYPESCRIPT ?? 'typescript'), {
	commit: '0'.repeat(40),
	protectedPaths: ['factory/policy.json'],
	hermeticExcludes: ['@x/b'],
})
const g = decode(JSON.parse(JSON.stringify(index)))
const run = (text) => plan(g, text)
const tests = (text) =>
	run(text)
		.tests.map((t) => t.path.replace('packages/', '').replace('/src/', '/'))
		.sort()
const diff = (path, line, oldText, newText, blob = gitBlob(Buffer.from(files[path])).slice(0, 7)) =>
	`diff --git a/${path} b/${path}\nindex ${blob}..1111111 100644\n--- a/${path}\n+++ b/${path}\n@@ -${line} +${line} @@\n-${oldText}\n+${newText}\n`

test('follows a symbol through a barrel, a namespace import and a package boundary', () =>
	assert.deepEqual(tests('packages/a/src/one.js#one'), [
		'a/one.spec.js',
		'b/dynamic.spec.js',
		'b/one.spec.js',
		'b/spawn.spec.js',
	]))
test('a test that spawns a process depends on all code of its package', () =>
	assert.deepEqual(tests('other'), ['b/other.spec.js', 'b/spawn.spec.js']))
test('does not select a consumer of an unrelated symbol', () => assert.ok(!tests('one').includes('b/other.spec.js')))
test('follows dynamic imports and path literals', () =>
	assert.deepEqual(tests('two'), ['b/dynamic.spec.js', 'b/path.spec.js']))
test('a diff inside a body equals the symbol query', () =>
	assert.deepEqual(
		tests(diff('packages/a/src/one.js', 5, '\treturn 1', '\treturn 2')),
		tests('packages/a/src/one.js#one'),
	))
test('a comment edit selects no runtime test but keeps typecheck', () => {
	const p = run(diff('packages/a/src/one.js', 2, ' * Doc.', ' * Docs.'))
	assert.equal(p.tests.length, 0)
	assert.ok(p.commands.some((c) => c.run.includes('--target=typecheck --projects=@x/a,@x/b')))
})
test('a stale base widens to the whole file and says so', () => {
	const p = run(diff('packages/a/src/one.js', 2, 'x', 'y', 'abcdef0'))
	assert.deepEqual(
		p.tests.map((t) => t.path),
		run('packages/a/src/one.js').tests.map((t) => t.path),
	)
	assert.ok(p.tests.length > 3)
	assert.ok(p.notes.some((n) => /base differs/.test(n.text)))
})
test('eager initializers reach every importer of the module', () => {
	const p = run('packages/a/src/eager.js#make')
	assert.ok([...p.tests, ...p.loadOnly].some((t) => t.path === 'packages/b/src/other.spec.js'))
})
test('a changed re-export selects every importer', () =>
	assert.ok(
		tests(diff('packages/a/src/index.js', 1, "export { one } from './one.js'", '')).includes('b/other.spec.js'),
	))
test('reports a symbol nothing tests', () => {
	assert.deepEqual(
		run('lonely').unwitnessed.map((u) => u.name),
		['lonely'],
	)
	assert.deepEqual(run('nope').unknown, ['nope'])
})
test('manifest changes fall back to the package and its dependents', () =>
	assert.equal(tests('packages/a/package.json').length, 6))
test('root configuration selects everything', () => assert.equal(tests('pnpm-lock.yaml').length, 6))
test('protected paths ask for a maintainer', () =>
	assert.ok(run('factory/policy.json').notes.some((n) => n.level === 'approval')))
test('builds an app before its own tests run the binary', () => {
	const p = plan(
		decode({ ...index, packages: index.packages.map((x, i) => (i === 1 ? { ...x, scripts: ['build:app'] } : x)) }),
		'one',
	)
	assert.match(p.commands[0].run, /--targets=build:dist,build:app --projects=@x\/a,@x\/b$/)
})
test('warns when the pre-push gate skips an affected suite', () =>
	assert.ok(run('one').commands.some((c) => c.warn?.includes('@x/b'))))
test('empty, prose and binary input never throw', () => {
	assert.equal(run('').empty, true)
	assert.equal(run('hello world').empty, true)
	assert.equal(
		run('diff --git a/x.png b/x.png\nindex 1..2 100644\nBinary files a/x.png and b/x.png differ\n').changes[0],
		'x.png',
	)
})
test('hunk counts, not prefixes, delimit content', () => {
	const [f, ...rest] = parseDiff(
		'diff --git a/q.sql b/q.sql\nindex 1..2 100644\n--- a/q.sql\n+++ b/q.sql\n@@ -3,2 +3,2 @@\n--- old comment\n+++ new comment\n keep\n',
	)
	assert.equal(rest.length, 0)
	assert.deepEqual(f.removed, [3])
})
test('quoted, renamed, CRLF, unprefixed and truncated diffs', () => {
	assert.equal(
		parseDiff(
			'diff --git "a/\\303\\251.js" "b/\\303\\251.js"\n--- "a/\\303\\251.js"\n+++ "b/\\303\\251.js"\n@@ -1 +1 @@\n-a\n+b\n',
		)[0].path,
		'é.js',
	)
	const r = parseDiff('diff --git a/x.js b/y.js\nsimilarity index 100%\nrename from x.js\nrename to y.js\n')[0]
	assert.deepEqual([r.old, r.path], ['x.js', 'y.js'])
	assert.deepEqual(
		parseDiff('--- packages/a/z.js\r\n+++ packages/a/z.js\r\n@@ -4 +4 @@\r\n-a\r\n+b\r\n')[0].removed,
		[4],
	)
	assert.equal(parseDiff('--- a/z.js\n+++ b/z.js\n@@ -1,9 +1,9 @@\n a\n')[0].truncated, true)
})
test('command arguments are shell quoted', () => {
	const path = "packages/a/src/$(touch x)'.spec.js"
	const p = run(
		`diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+x\n`,
	)
	const command = p.commands.find((c) => c.run.includes('vitest')).run.replace(/^.*vitest run /, '')
	assert.equal(execFileSync('sh', ['-c', `printf %s ${command}`]).toString(), path.slice('packages/a/'.length))
})
