import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { migrateSource } from './v1-to-v2.mjs'

const bindings = [
	"import { createMemoryClient, createTevmNode, createZevmEngine } from 'tevm'",
	"import { tevmDeal, tevmMine, tevmSetAccount } from '@tevm/actions'",
	'const client = createMemoryClient()',
].join('\n')

const pairs = [
	["createMemoryClient({ miningConfig: { type: 'manual' } })", 'createMemoryClient({ mining: { auto: false } })'],
	['createTevmNode({ "miningConfig": { "type": "auto", } })', 'createTevmNode({ "mining": { "auto": true, } })'],
	[
		"createZevmEngine({ miningConfig: { /* keep */ type: 'interval', blockTime: f(2, { k: 1 }) } })",
		'createZevmEngine({ mining: { /* keep */ auto: false, interval: f(2, { k: 1 }) } })',
	],
	['await client.tevmMine({ blockCount: 2 })', 'await client.tevmMine({ blocks: 2 })'],
	[
		'await tevmMine({ blockCount: 1, request }, { "blockCount": count })',
		'await tevmMine({ blockCount: 1, request }, { "blocks": count })',
	],
	['await client?.tevmMine?.({ blockCount })', 'await client?.tevmMine?.({ blocks: blockCount })'],
	[
		'await tevmSetAccount({ stateDiff: {}, request }, { address, stateDiff })',
		'await tevmSetAccount({ stateDiff: {}, request }, { address, storage: stateDiff })',
	],
	[
		'await client.tevmSetAccount({ address, stateDiff: { state: 1 } })',
		'await client.tevmSetAccount({ address, storage: { state: 1 } })',
	],
	[
		'await tevmDeal({ account, request }, { account, amount })',
		'await tevmDeal({ account, request }, { address: account, amount })',
	],
	[
		'await client.tevmDeal({ erc20, account: holder, amount })',
		'await client.tevmDeal({ erc20, address: holder, amount })',
	],
	[
		'await tevmDeal({ account, request }, ({ ...{ erc20, account }, amount } satisfies Options))',
		'await tevmDeal({ account, request }, ({ ...{ erc20, address: account }, amount } satisfies Options))',
	],
]
for (const [before, after] of pairs) {
	test(`rewrites ${before}`, () => {
		const source = `${bindings}\n${before}`
		const code = `${bindings}\n${after}`
		assert.deepEqual(migrateSource(source), { code, warnings: [] })
		assert.equal(migrateSource(code).code, code)
	})
}

test('uses TEVM bindings, aliases, namespace imports, and client types', () => {
	const source = [
		"import { createMemoryClient as create } from 'tevm'",
		"import type { MemoryClient } from '@tevm/memory-client'",
		"import * as actions from 'tevm/actions'",
		'const original = create()',
		'const client = original',
		'function run(typed: MemoryClient) { typed.tevmMine({ blockCount: 1 }) }',
		'const { tevmMine: mine } = client',
		'mine({ blockCount: 2 })',
		"actions['tevmMine'](client, { blockCount: 3 })",
		'function other(create, client, actions) {',
		"  create({ miningConfig: { type: 'manual' } })",
		'  client.tevmMine({ blockCount: 4 })',
		'  actions.tevmMine(client, { blockCount: 5 })',
		'}',
	].join('\n')
	const code = source.replaceAll(/blockCount: ([123])/g, 'blocks: $1')
	assert.deepEqual(migrateSource(source), { code, warnings: [] })
})

test('recognizes TEVM CommonJS bindings and ignores shadowed require', () => {
	const source = [
		"const { createMemoryClient: create } = require('tevm')",
		"const actions = require('@tevm/actions')",
		'const client = create()',
		'actions.tevmMine(client, { blockCount: 1 })',
		'function run(require) {',
		"  const { createMemoryClient } = require('tevm')",
		"  createMemoryClient({ miningConfig: { type: 'manual' } })",
		'}',
	].join('\n')
	assert.deepEqual(migrateSource(source, 'fixture.cjs'), {
		code: source.replace('blockCount: 1', 'blocks: 1'),
		warnings: [],
	})
})

test('preserves literals, unrelated bindings, nested options and the standalone client argument', () => {
	const source = [
		bindings,
		'// getVm() tevmMine({ blockCount: 1 })',
		"const example = 'tevm/bundler/vite-plugin'",
		'const pattern = /tevmMine\\({ blockCount: 1 }\\)/',
		'if (ok) /tevmMine({blockCount:1})/.test(text)',
		`const template = \`tevmMine({ blockCount: \${\`value \${1}\`} })\``,
		"import { createZevmEngine as externalFactory } from 'unrelated'",
		"externalFactory({ miningConfig: { type: 'manual' } })",
		"const payload = { miningConfig: { type: 'manual' } }",
		"createTevmNode({ payload: { miningConfig: { type: 'manual' } } })",
		'createMemoryClient({}, payload)',
		'client.tevmMine({ nested: { blockCount: 1 } })',
		'other.tevmMine({ blockCount: 1 })',
		'tevmMine({ blockCount: 1, request })',
		'function run() { function tevmMine({ blockCount }) {} tevmMine({ blockCount: 1 }) }',
	].join('\n')
	assert.deepEqual(migrateSource(source), { code: source, warnings: [] })
})

test('supports TSX and preserves markup', () => {
	const source = `${bindings}\nconst button = <button onClick={() => client.tevmMine({ blockCount: 1 })}>Mine</button>`
	assert.deepEqual(migrateSource(source, 'button.tsx'), { code: source.replace('blockCount', 'blocks'), warnings: [] })
})

test('warns about full-storage replacement, including the empty-state clear', () => {
	const source = [
		bindings,
		'client.tevmSetAccount({ address, state: {} })',
		'tevmSetAccount(client, { address, state: snapshot, stateDiff })',
		'client.tevmSetAccount({ ...options, ["state"]: snapshot })',
	].join('\n')
	const { code, warnings } = migrateSource(source)
	assert.equal(code, source)
	assert.deepEqual(
		warnings.map(({ line }) => line),
		[4, 5, 6],
	)
	for (const warning of warnings) assert.match(warning.message, /replaced all storage.*patches slots/)
})

test('warns about ambiguous deal options and leaves them in place', () => {
	const source = [
		bindings,
		'client.tevmDeal({ ...opts, account, amount })',
		'tevmDeal(client, { erc20, account, ...opts, amount })',
		'tevmDeal(client, { account, [key]: erc20, amount })',
		'tevmDeal(...args, { account, amount })',
		'tevmDeal(client, options)',
		'tevmDeal(client, { account })',
	].join('\n')
	const { code, warnings } = migrateSource(source)
	assert.equal(code, source)
	assert.deepEqual(
		warnings.map(({ line }) => line),
		[4, 5, 6, 7, 8, 9],
	)
	assert.match(warnings[0].message, /non-literal spread/)
	assert.match(warnings[5].message, /explicit amount/)
})

test('warns on legacy mining.interval and preserves the value on every run', () => {
	const source = [
		bindings,
		'createMemoryClient({ mining: { interval: 5000 } })',
		'createTevmNode({ mining: { auto: false, interval: 5 } })',
		'createZevmEngine({ mining: { ["interval"]: period } })',
		'const payload = { mining: { interval: 5000 } }',
		'createMemoryClient({ ...base, mining: { interval: 5000 } })',
	].join('\n')
	const result = migrateSource(source)
	assert.equal(result.code, source)
	const intervalWarnings = result.warnings.filter(({ message }) => /milliseconds\. V2 uses whole seconds/.test(message))
	assert.deepEqual(
		intervalWarnings.map(({ line }) => line),
		[4, 5, 6, 8],
	)
	assert.match(result.warnings.find(({ message }) => message.includes('spread')).message, /non-literal spread/)
	assert.deepEqual(migrateSource(result.code), result)
})

test('warns with source lines for each removed API and leaves it in place', () => {
	const source = [
		bindings,
		"import { vitePluginTevm } from 'tevm/bundler/vite-plugin'",
		"const old = require('tevm/bundler')",
		"await import('tevm/bundler/compiler')",
		'await client.getVm()',
		'const transport = options.fork?.transport',
		'createMemoryClient({ fork: { transport: http(url)({}) } })',
	].join('\n')
	const { code, warnings } = migrateSource(source)
	assert.equal(code, source)
	assert.deepEqual(
		warnings.map(({ line }) => line),
		[4, 5, 6, 7, 8, 9],
	)
	assert.match(warnings[0].message, /devDependencies.*evmts\/compiler.*evmts\/tevm-bundler/)
	assert.match(warnings[3].message, /getVm\(\) was removed/)
	assert.match(warnings[4].message, /fork.transport was removed/)
})

test('leaves conflicting or dynamic options for manual review', () => {
	const source = [
		bindings,
		'createMemoryClient({ mining: {}, miningConfig: makeConfig() })',
		'createTevmNode({ miningConfig: { type: dynamicMode } })',
		'client.tevmMine({ blocks: 2, blockCount: 1 })',
		'client.tevmSetAccount({ address, storage: {}, stateDiff })',
		'tevmDeal(client, { address, account, amount })',
	].join('\n')
	const { code, warnings } = migrateSource(source)
	assert.equal(code, source)
	assert.deepEqual(
		warnings.map(({ line }) => line),
		[4, 5, 6, 7, 8],
	)
})

test('previews and applies edits to explicit paths, excluding dependency and build directories', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-codemod-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const file = join(root, 'client.ts')
	const ignored = join(root, 'node_modules')
	mkdirSync(ignored)
	const legacy = `${bindings}\nclient.getVm()\nclient.tevmMine({ blockCount: 2 })\n`
	writeFileSync(file, legacy)
	writeFileSync(join(ignored, 'vendor.js'), legacy)

	const script = fileURLToPath(new URL('./v1-to-v2.mjs', import.meta.url))
	const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
	const preview = run('--dry-run', root, file)
	assert.equal(preview.status, 0)
	assert.match(preview.stdout, /Would update .*client\.ts/)
	assert.match(preview.stderr, /client\.ts:4: getVm/)
	assert.equal(readFileSync(file, 'utf8'), legacy)

	const update = run(root)
	assert.equal(update.status, 0)
	assert.equal(readFileSync(file, 'utf8'), legacy.replace('blockCount', 'blocks'))
	assert.equal(readFileSync(join(ignored, 'vendor.js'), 'utf8'), legacy)
	assert.equal(run(root).stdout, '')
	assert.equal(run('--unknown').status, 1)
})
