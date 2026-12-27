import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const fence = (code, language = 'ts') => [`\`\`\`${language}`, code, '```', ''].join('\n')

const fixture = (t, { linked = true } = {}) => {
	const root = mkdtempSync(join(tmpdir(), 'tevm-core-samples-'))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const site = join(root, 'sites/core')
	const runner = join(site, 'scripts/verify-samples.mjs')
	const workspace = join(root, 'tevm')
	const installed = join(site, 'node_modules/tevm')
	for (const dir of [workspace, join(site, 'node_modules'), join(site, 'scripts'), join(site, 'pages/guides')])
		mkdirSync(dir, { recursive: true })
	copyFileSync(new URL('./verify-samples.mjs', import.meta.url), runner)
	const manifest = JSON.stringify({ name: 'tevm', version: '2.0.0' })
	writeFileSync(join(workspace, 'package.json'), manifest)
	const link = () => symlinkSync(workspace, installed, 'junction')
	if (linked) link()
	else {
		mkdirSync(installed)
		writeFileSync(join(installed, 'package.json'), manifest)
	}
	const page = (name, source) => writeFileSync(join(site, 'pages', name), source)
	const run = (...args) =>
		spawnSync(process.execPath, [runner, ...args], {
			cwd: site,
			encoding: 'utf8',
		})
	return { installed, link, page, run }
}

test('samples require the workspace link even when another tevm has the same version', (t) => {
	const { installed, link, page, run } = fixture(t, { linked: false })
	page('index.mdx', fence("import 'tevm/package.json' with { type: 'json' }").repeat(10))
	const copy = run()
	assert.equal(copy.status, 1)
	assert.match(copy.stderr, /Expected the workspace tevm package/)

	rmSync(installed, { recursive: true })
	link()
	const linked = run()
	assert.equal(linked.status, 0, linked.stderr)
	assert.match(linked.stdout, /Executed 10 samples against tevm@2\.0\.0/)
})

test('the full run reports later failures after a fork failure, while local skips only the fork page', (t) => {
	const { page, run } = fixture(t)
	const local = fence('export {}').repeat(9)
	page('guides/forking.mdx', fence("throw new Error('upstream unavailable')"))
	page('index.mdx', local + fence('process.exit(7)'))
	const full = run()
	assert.equal(full.status, 1)
	assert.match(full.stderr, /upstream unavailable/)
	assert.match(full.stderr, /Sample 11 failed in pages[\\/]index\.mdx: exited with status 7/)
	assert.match(full.stderr, /2 of 11 samples failed/)

	const brokenLocal = run('--local')
	assert.equal(brokenLocal.status, 7)
	assert.match(brokenLocal.stderr, /Sample 11 failed in pages[\\/]index\.mdx: exited with status 7/)
	assert.doesNotMatch(brokenLocal.stderr, /upstream unavailable/)

	page('index.mdx', local)
	const offline = run('--local')
	assert.equal(offline.status, 0, offline.stderr)
	assert.match(offline.stdout, /Executed 9 samples .*1 network sample omitted/)
})

test('TypeScript fences support erasable types and metadata', (t) => {
	const { page, run } = fixture(t)
	const code =
		"import type { Stats } from 'node:fs'\nconst size: Stats['size'] = 1\nif (size !== 1) throw new Error('bad size')"
	page('index.mdx', fence(code, 'typescript [file.ts]') + fence('const n: number = 1').repeat(9))
	const result = run()
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /Executed 10 samples/)
})

test('reports the timeout and page when a sample is slow to exit', (t) => {
	const { page, run } = fixture(t)
	page('index.mdx', fence('export {}').repeat(9) + fence('setTimeout(() => {}, 1500)'))
	const result = run('--timeout=500')
	assert.equal(result.status, 1)
	assert.match(result.stderr, /Sample 10 failed in pages[\\/]index\.mdx: timed out after 500 ms/)
})

test('rejects invalid timeouts without starting a sample', (t) => {
	const { page, run } = fixture(t)
	page('index.mdx', fence('export {}').repeat(10))
	const result = run('--timeout=0')
	assert.equal(result.status, 1)
	assert.match(result.stderr, /--timeout must be a positive integer/)
})

test('the fork guide requires an archive endpoint before creating a client', (t) => {
	const { installed } = fixture(t)
	const guide = readFileSync(new URL('../pages/guides/forking.mdx', import.meta.url), 'utf8')
	const sample = guide.match(/^`{3}ts\n([\s\S]*?)^`{3}/m)?.[1]
	assert.ok(sample)
	writeFileSync(
		join(installed, 'package.json'),
		JSON.stringify({
			type: 'module',
			exports: { '.': './index.js', './common': './index.js' },
		}),
	)
	writeFileSync(
		join(installed, 'index.js'),
		"export const mainnet = { id: 1 }; export function createMemoryClient() { throw new Error('unexpected client') }",
	)
	for (const url of [undefined, '  ']) {
		const result = spawnSync(process.execPath, ['--input-type=module-typescript', '--eval', sample], {
			cwd: join(installed, '../..'),
			env: { MAINNET_RPC_URL: url },
			encoding: 'utf8',
		})
		assert.equal(result.status, 1)
		assert.match(result.stderr, /Set MAINNET_RPC_URL .*archive.*20,000,000/)
		assert.doesNotMatch(result.stderr, /unexpected client/)
	}
})

// 4dd622dfb3b65dee6b5e7f47a79b6a72c40fcc1a and adb92d5e1c3b8f074c5847172d03193a39157526:
// launch real Node snippets against the production error class and observe every child execution.
test('generated sample failures retain the first exit code and execute every later real snippet', (t) => {
	const { installed, page, run } = fixture(t)
	const ledger = join(installed, 'executed.txt')
	const errorModule = new URL('../../../packages/errors/src/ethereum/InternalErrorError.js', import.meta.url).href
	let seed = 0x4dd622df
	const samples = []
	for (let i = 0; i < 64; i++) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const amount = BigInt(seed) * (i % 2 ? -1n : 1n)
		const code = [
			`import { appendFileSync } from 'node:fs'`,
			`import { InternalError } from ${JSON.stringify(errorModule)}`,
			`const amount: bigint = ${amount}n`,
			`const error = new InternalError('sample', { cause: { amount } })`,
			`if (error.details !== JSON.stringify({ amount: amount.toString() })) throw new Error('lost diagnostic')`,
			`appendFileSync(${JSON.stringify(ledger)}, '${i}\\n')`,
			...(i === 1
				? ['process.exit(7)']
				: i === 31
					? ["throw new Error('later failure')"]
					: i === 62
						? ["process.kill(process.pid, 'SIGTERM')"]
						: []),
		].join('\n')
		samples.push(fence(code, i % 2 ? 'typescript [sample.ts]' : 'ts twoslash'))
	}
	page('index.mdx', samples.join('\n') + fence("throw new Error('illustrative must not execute')", 'bash'))
	const result = run()
	assert.equal(result.status, 7, result.stderr)
	assert.match(result.stderr, /Sample 2 failed .*exited with status 7/)
	assert.match(result.stderr, /Sample 32 failed .*exited with status 1/)
	assert.match(result.stderr, /Sample 63 failed .*terminated by SIGTERM/)
	assert.match(result.stderr, /3 of 64 samples failed \(1 illustrative fence skipped\)/)
	assert.doesNotMatch(result.stderr, /illustrative must not execute|lost diagnostic/)
	assert.deepEqual(
		readFileSync(ledger, 'utf8').trim().split('\n'),
		Array.from({ length: 64 }, (_, i) => String(i)),
	)
})

test('unknown fence languages fail before any child is executed', (t) => {
	const { installed, page, run } = fixture(t)
	const ledger = join(installed, 'unexpected.txt')
	const sentinel = fence(
		`import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(ledger)}, 'executed')`,
	).repeat(10)
	for (const language of ['', 'tss', 'javascript', 'TS']) {
		page('index.mdx', sentinel + fence('export {}', language))
		const result = run()
		assert.equal(result.status, 1)
		assert.match(result.stderr, /fence with unknown language/)
		assert.throws(() => readFileSync(ledger), { code: 'ENOENT' })
	}
})
