import assert from 'node:assert/strict'
import { test } from 'node:test'
import docsAssert, { onCheck, sampleLine, show } from '../src/assert.mjs'
import { linkImports } from '../src/imports.mjs'

const link = (code) => linkImports(code, (specifier) => `/r/${specifier}`)

test('links every leading import form and preserves line numbers', () => {
	const code = `// lead\nimport a from 'one'\nimport {\n  b,\n  c as d,\n} from "two";\n/* x */ import * as e from 'three'\nimport 'four'\nconst f = 1`
	const linked = link(code)
	for (const name of ['one', 'two', 'three', 'four']) assert.ok(linked.includes(`"/r/${name}"`))
	assert.equal(linked.split('\n').length, code.split('\n').length)
})

test('does not touch import-like text after the prologue', () => {
	const body = "const text = `\nimport x from 'nope'\n`\nconst y = \"import z from 'nope'\"\n"
	assert.equal(link(`import a from 'one'\n${body}`), `import a from "/r/one"\n${body}`)
	assert.equal(link("import('dynamic')"), "import('dynamic')")
})

test('the documentation assert agrees with node:assert/strict', () => {
	onCheck(() => {})
	const values = [
		0,
		-0,
		1,
		1n,
		'1',
		NaN,
		null,
		undefined,
		[],
		[1],
		{},
		{ a: 1 },
		{ a: undefined },
		{ b: undefined },
		new Uint8Array([1]),
	]
	const passes = (fn) => {
		try {
			fn()
			return true
		} catch {
			return false
		}
	}
	for (const operator of ['equal', 'notEqual', 'deepEqual'])
		for (const a of values)
			for (const b of [...values, [1], { a: 1 }, new Uint8Array([1])])
				assert.equal(
					passes(() => docsAssert[operator](a, b)),
					passes(() => assert[operator](a, b)),
					`${operator} ${show(a)} ${show(b)}`,
				)
	for (const a of values)
		assert.equal(
			passes(() => docsAssert(a)),
			passes(() => assert(a)),
		)
})

test('renders reader-facing values without recursion failures', () => {
	const loop = { n: 5n }
	loop.self = loop
	assert.equal(show(loop), '{ n: 5n, self: [Circular] }')
	assert.equal(show([1n, 'a', null]), '[1n, "a", null]')
})

test('finds the sample line in V8, SpiderMonkey and JavaScriptCore stacks', () => {
	assert.equal(sampleLine('Error\n    at x (http://h/a.js:1:2)\n    at blob:http://h/1-2:14:10'), 14)
	assert.equal(sampleLine('check@http://h/a.js:1:2\n@blob:http://h/1-2:9:3'), 9)
	assert.equal(sampleLine('module code@blob:http://h/1-2:7:3'), 7)
	assert.equal(sampleLine('Error\n at http://h/a.js:1:2'), undefined)
})
