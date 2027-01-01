// Real Chromium against the real runtime bundle. Reference values come from native ZEVM in Node.
// env: SAMPLES, RUNTIME, DEPS (directory whose node_modules/tevm is `build.mjs --node` output)
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { serve } from '../bench/serve.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const { SAMPLES, RUNTIME, DEPS } = process.env
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const samples = [...read(SAMPLES), ...read(fileURLToPath(new URL('probe.json', import.meta.url)))]
const local = (path) => fileURLToPath(new URL(path, import.meta.url))
let browser
let host

before(async () => {
	host = await serve({ samples, runtime: RUNTIME })
	browser = await chromium.launch()
})
after(async () => {
	await browser?.close()
	host?.close()
})

const open = async (t, path = '/fixture', prepare = async () => {}) => {
	const context = await browser.newContext()
	t.after(() => context.close())
	const page = await context.newPage()
	const requests = []
	page.on('request', (request) => requests.push(new URL(request.url()).pathname))
	await prepare(page)
	await page.goto(host.origin + path)
	await page.locator('.tevm-live').first().waitFor()
	return { context, page, requests }
}
const sampleAt = (page, id) => page.locator(`pre[data-id="${id}"] + .tevm-live`)
const settle = async (live) => {
	await live.locator('.tevm-live__status', { hasText: /Passed|Failed/ }).waitFor({ timeout: 60_000 })
	return live.locator('.tevm-live__status').textContent()
}
const runEdited = async (page, code, id = samples[0].id) => {
	const live = sampleAt(page, id)
	if (await live.locator('textarea').isHidden()) await live.getByRole('button', { name: /Edit/ }).click()
	await live.locator('textarea').fill(code)
	await live.locator('textarea').press('Control+Enter')
	return live
}
/** Drive the runner itself, for transcripts richer than the rendered evidence. */
const runDirect = (page, code) =>
	page.evaluate(
		async ({ code, origin }) => {
			const { createRunner } = await import('/_tevm/runner.js')
			globalThis.runner ??= createRunner({
				base: `${location.origin}/_tevm/`,
				env: { MAINNET_RPC_URL: `${origin}/upstream` },
			})
			return globalThis.runner.run(code)
		},
		{ code, origin: host.origin },
	)

test('every documentation sample and probe observes exactly what native ZEVM observes', async (t) => {
	// The native fork blocks its event loop, so the reference runs in its own process.
	const file = process.env.ALL_SAMPLES
	const { stdout } = await promisify(execFile)(
		process.execPath,
		[local('../bench/native-transcript.mjs'), file, DEPS],
		{
			env: { ...process.env, MAINNET_RPC_URL: `${host.origin}/upstream` },
			maxBuffer: 1 << 26,
		},
	)
	const native = JSON.parse(stdout)
	const { page } = await open(t)
	let values = 0
	for (const { id, code } of samples) {
		const { ok, error, checks, logs, rpc } = await runDirect(page, code)
		assert.equal(ok, true, `${id}: ${error}`)
		assert.equal(native[id].ok, true, `native ${id}: ${native[id].error}`)
		assert.ok(rpc.length > 0, id)
		assert.deepEqual(
			{ checks: checks.map((c) => c.actual), logs: logs.map((l) => l.text) },
			{ checks: native[id].checks, logs: native[id].logs },
			id,
		)
		values += checks.length + logs.length
	}
	t.diagnostic(`${samples.length} programs, ${values} observed values identical`)
	assert.ok(host.upstreamCalls.includes('eth_getBalance'))
})

test('a reader who never runs a sample downloads no runtime', async (t) => {
	const { page, requests } = await open(t)
	await page.mouse.wheel(0, 4000)
	await page.waitForTimeout(300)
	assert.deepEqual(
		requests.filter((path) => /wasm|worker|manifest|tevm\.js/.test(path)),
		[],
	)
	assert.equal(await page.locator('.tevm-live').count(), samples.length)
})

test('the button path reports checks, observed values and EVM calls accessibly', async (t) => {
	const { page } = await open(t)
	const live = sampleAt(page, 'guides/actions#1')
	const run = live.getByRole('button', { name: /^Run Sample/ })
	await run.focus()
	await page.keyboard.press('Enter')
	assert.match(await settle(live), /^Passed: 3 checks, \d+ EVM calls, \d+ ms$/)
	assert.match(await live.textContent(), /assert\.equal\(account\.nonce, 2n\) observed 2n/)
	assert.equal(await live.getByRole('status').count(), 1)
})

test('an edited assumption produces the new real value at the right line', async (t) => {
	const { page } = await open(t)
	const { code } = samples.find(({ id }) => id === 'guides/actions#1')
	const edited = code.replace('balance: 25n', 'balance: 26n')
	const line = edited.split('\n').findIndex((text) => text.includes('account.balance')) + 1
	const live = await runEdited(page, edited)
	assert.equal(await settle(live), `Failed at line ${line}: got 26n, expected 25n`)
})

test('negative controls fail', async (t) => {
	const { page } = await open(t)
	const cases = [
		["import assert from 'node:assert/strict'\nassert.equal(1n, 1)", /got 1n, expected 1/],
		["import x from 'left-pad'\nawait x", /"left-pad" is not available here/],
		["import { nope } from 'tevm'\nawait nope", /nope/],
		["import { createMemoryClient } from 'tevm'\nawait (", /Unexpected end of input/],
		["import { http } from 'tevm'\nPromise.reject(new Error('floating'))\nawait 0", /floating/],
		[
			"import { createMemoryClient } from 'tevm'\nconst c = createMemoryClient()\nawait c.request({ method: 'eth_notAMethod' })",
			/./,
		],
	]
	for (const [code, expected] of cases) {
		const result = await runDirect(page, code)
		assert.equal(result.ok, false, code)
		assert.match(result.error, expected)
	}
})

test('runs share no state', async (t) => {
	const { page } = await open(t)
	const first = await runDirect(page, "import 'tevm'\nglobalThis.leak = 1\nObject.prototype.leak = 1")
	const second = await runDirect(page, "import 'tevm'\nconsole.log(typeof leak, ({}).leak)")
	assert.equal(first.ok, true)
	assert.equal(second.logs[0].text, 'undefined undefined')
	assert.equal(await page.evaluate(() => ({}).leak), undefined)
})

test('an infinite loop leaves the page responsive and can be stopped', async (t) => {
	const { page } = await open(t)
	const live = await runEdited(page, "import 'tevm'\nwhile (true) {}")
	await page.waitForTimeout(500)
	const frames = await page.evaluate(
		() =>
			new Promise((done) => {
				let count = 0
				const stop = performance.now() + 300
				const tick = () => {
					count += 1
					if (performance.now() < stop) requestAnimationFrame(tick)
					else done(count)
				}
				tick()
			}),
	)
	assert.ok(frames > 5, `${frames} frames`)
	await live.getByRole('button', { name: /^Run Sample/ }).click()
	assert.match(await settle(live), /Failed: Stopped/)
})

test('a failed download is reported and a retry succeeds', async (t) => {
	const { page } = await open(t, '/fixture', (p) => p.route('**/zevm.wasm', (route) => route.abort(), { times: 1 }))
	const live = sampleAt(page, 'guides/actions#3')
	await page.evaluate(
		(index) => document.querySelectorAll('.tevm-live button:first-child')[index].click(),
		samples.findIndex((s) => s.id === 'guides/actions#3'),
	)
	assert.match(await settle(live), /^Failed/)
	await live.getByRole('button', { name: /^Run/ }).click()
	await live.locator('.tevm-live__status', { hasText: 'Passed' }).waitFor()
})

test('after one run, edits keep working offline', async (t) => {
	const { page, context } = await open(t)
	const { code } = samples.find(({ id }) => id === 'getting-started#2')
	assert.equal((await runDirect(page, code)).ok, true)
	await context.setOffline(true)
	const result = await runDirect(page, code.replaceAll('602a', '602b').replace('42n', '43n'))
	assert.equal(result.ok, true, result.error)
})

test('content swapped by client-side navigation is enhanced once, and unmount restores the page', async (t) => {
	const { page } = await open(t)
	await page.evaluate(() => {
		const pre = document.querySelector('pre').cloneNode(true)
		document.querySelector('main').replaceChildren(pre)
	})
	await page.waitForFunction(() => document.querySelectorAll('.tevm-live').length === 1)
	await page.waitForTimeout(100)
	assert.equal(await page.locator('.tevm-live').count(), 1)
	await page.evaluate(() => globalThis.unmountLive())
	assert.equal(await page.locator('.tevm-live').count(), 0)
	assert.equal(await page.locator('pre').count(), 1)
})
