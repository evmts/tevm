/**
 * Drives real Chromium against the built pages. Prints JSON; exits 1 if a behaviour check fails.
 * usage: node bench/browser.mjs <dist> [--vocs <vocs build>] [--vocs-live <inject-vocs output>] [--runs 15]
 * Needs `playwright` resolvable, locally or from the global npm root.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIXTURE_BALANCE, serve } from '../serve.mjs'

const option = (name, fallback) => {
	const index = process.argv.indexOf(`--${name}`)
	return index < 0 ? fallback : process.argv[index + 1]
}
const dist = resolve(process.argv[2] ?? 'dist')
const vocs = option('vocs')
const vocsLive = option('vocs-live')
const RUNS = Number(option('runs', 15))
const require = createRequire(import.meta.url)
const loadPlaywright = () => {
	try {
		return require('playwright')
	} catch {
		return require(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright'))
	}
}
const { chromium } = loadPlaywright()
const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))]
const stats = (values) => ({
	median: Number(quantile(values, 0.5).toFixed(1)),
	p95: Number(quantile(values, 0.95).toFixed(1)),
	n: values.length,
})
const LINKS = {
	local: undefined,
	// 9 Mbit/s with 60 ms, and 1.6 Mbit/s with 150 ms, per request.
	fast4g: { latencyMs: 60, bytesPerMs: 1125 },
	slow4g: { latencyMs: 150, bytesPerMs: 200 },
}
const PAGE = '/getting-started'
const LOOP = `import { createMemoryClient } from 'tevm'
const client = createMemoryClient()
const to = '0x1212121212121212121212121212121212121212'
await client.setCode({ address: to, bytecode: '0x62003a985b600190038060045700' })
await client.call({ to, gas: 29_000_000n })`

const browser = await chromium.launch()
const checks = []
const check = async (name, work) => {
	try {
		const note = await work()
		checks.push({ name, ok: true, ...(note === undefined ? {} : { note }) })
	} catch (error) {
		checks.push({ name, ok: false, note: error.message.split('\n')[0] })
	}
}
const openPage = async (port, path = PAGE, options = {}) => {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
	const page = await context.newPage()
	page.setDefaultTimeout(60_000)
	const received = { bytes: 0 }
	const cdp = await context.newCDPSession(page)
	await cdp.send('Network.enable')
	cdp.on('Network.loadingFinished', ({ encodedDataLength }) => {
		received.bytes += encodedDataLength
	})
	await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'load' })
	return { context, page, received }
}
const cellAt = (page, index) => page.locator('[data-tevm-cell]').nth(index)
const nextRun = (page, action) =>
	page.evaluate(
		([source]) =>
			new Promise((done) => {
				document.addEventListener('tevm-run', (event) => requestAnimationFrame(() => done(event.detail)), { once: true })
				new Function(source)()
			}),
		[action],
	)
const edit = (page, index, code) =>
	nextRun(
		page,
		`const cell = document.querySelectorAll('[data-tevm-cell]')[${index}]
		const box = cell.querySelector('textarea')
		box.value = ${JSON.stringify(code)}
		box.dispatchEvent(new Event('input'))`,
	)
const sourceOf = (page, index) => cellAt(page, index).locator('textarea').evaluate((box) => box.value)

/** Page load with no interaction. */
const measureLoad = async (directory, link) => {
	const { server, port } = await serve(directory, 0, link)
	const fcp = []
	const lcp = []
	let bytes
	for (let run = 0; run < RUNS; run++) {
		const { context, page, received } = await openPage(port)
		await page.waitForLoadState('networkidle')
		const paint = await page.evaluate(
			() =>
				new Promise((done) => {
					new PerformanceObserver((list) =>
						done({
							lcp: list.getEntries().at(-1).startTime,
							fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
						}),
					).observe({ type: 'largest-contentful-paint', buffered: true })
				}),
		)
		fcp.push(paint.fcp)
		lcp.push(paint.lcp)
		bytes = received.bytes
		await context.close()
	}
	server.close()
	return { fcpMs: stats(fcp), lcpMs: stats(lcp), transferredKB: Math.round(bytes / 1024) }
}

/** Cold cache: the click that first needs the runtime, until checks are on screen. */
const measureFirstRun = async (directory, link) => {
	const { server, port } = await serve(directory, 0, link)
	const values = []
	for (let run = 0; run < Math.min(RUNS, link ? 5 : RUNS); run++) {
		const { context, page } = await openPage(port)
		await page.waitForSelector('[data-live]')
		values.push(
			await page.evaluate(
				() =>
					new Promise((done) => {
						const cell = document.querySelectorAll('[data-tevm-cell]')[1]
						const started = performance.now()
						cell.addEventListener('tevm-run', () => requestAnimationFrame(() => done(performance.now() - started)))
						cell.querySelector('button.primary').click()
					}),
			),
		)
		await context.close()
	}
	server.close()
	return stats(values)
}

const report = {
	environment: { node: process.version, chromium: browser.version(), cpu: cpus()[0].model, cores: cpus().length, runs: RUNS },
}
const { server, port } = await serve(dist)

{
	const { context, page } = await openPage(port)
	await page.waitForSelector('[data-live]')
	const original = await sourceOf(page, 1)
	const passed = await nextRun(page, `document.querySelectorAll('[data-tevm-cell]')[1].querySelector('button.primary').click()`)
	await check('sample runs unedited in the page', () => assert.equal(passed.checks.filter(({ ok }) => ok).length, 2))

	const latency = []
	for (let run = 0; run < RUNS * 2; run++) {
		// Give the spare worker time to boot, as a person pausing between edits does.
		await page.waitForTimeout(300)
		const value = 1 + (run % 250)
		const code = original.replace('f3602a', `f360${value.toString(16).padStart(2, '0')}`).replace('42n', `${value}n`)
		const [elapsed, ok] = await page.evaluate(
			(source) =>
				new Promise((done) => {
					const cell = document.querySelectorAll('[data-tevm-cell]')[1]
					const box = cell.querySelector('textarea')
					const started = performance.now()
					cell.addEventListener('tevm-run', ({ detail }) => requestAnimationFrame(() => done([performance.now() - started, detail.ok])), { once: true })
					box.value = source
					box.dispatchEvent(new Event('input'))
				}),
			code,
		)
		assert.ok(ok, `edit ${value}`)
		latency.push(elapsed)
	}
	report.editToResultMs = { ...stats(latency), includesTypingPauseMs: 120 }

	await check('a wrong expectation is shown with its line', async () => {
		await edit(page, 1, original.replace('42n', '43n'))
		const status = await cellAt(page, 1).locator('.cell-status').textContent()
		assert.match(status, /^Line 17: AssertionError/)
		return status
	})
	await check('an infinite loop leaves the page responsive and can be stopped', async () => {
		await page.evaluate((source) => {
			const cell = document.querySelectorAll('[data-tevm-cell]')[1]
			cell.querySelector('textarea').value = source
			cell.querySelector('button.primary').click()
		}, 'while (true) {}')
		const gap = await longestFrame(page, 1000)
		await cellAt(page, 1).getByRole('button', { name: 'Stop' }).click()
		assert.equal(await cellAt(page, 1).locator('.cell-status').textContent(), 'Stopped.')
		assert.ok(gap < 200, `longest frame ${gap}`)
		const after = await edit(page, 1, original)
		assert.equal(after.ok, true)
		return `longest frame ${gap.toFixed(0)} ms, next run passed`
	})

	const long = await edit(page, 1, LOOP)
	assert.ok(long.ok, long.error?.message)
	await page.evaluate(() => {
		window.longest = 0
		let last = performance.now()
		const tick = (now) => {
			window.longest = Math.max(window.longest, now - last)
			last = now
			requestAnimationFrame(tick)
		}
		requestAnimationFrame(tick)
	})
	const opened = Date.now()
	await cellAt(page, 1).getByRole('button', { name: /Step through eth_call/ }).click()
	await page.waitForSelector('.step-view .current')
	const openMs = Date.now() - opened
	const steps = Number(await page.locator('.cell-stepper input').getAttribute('max')) + 1
	const seeks = await page.evaluate(async (count) => {
		const panel = document.querySelector('.cell-stepper:not([hidden])')
		const slider = panel.querySelector('input')
		const times = []
		for (let index = 0; index < 200; index++) {
			const step = (index * 7919) % count
			const started = performance.now()
			await new Promise((done) => {
				panel.addEventListener('frame', ({ detail }) => done(detail === step ? undefined : Promise.reject(new Error('wrong step'))), { once: true })
				slider.value = step
				slider.dispatchEvent(new Event('input'))
			})
			times.push(performance.now() - started)
		}
		return times
	}, steps)
	report.trace = { steps, openMs, seekMs: stats(seeks), longestFrameMs: Math.round(await page.evaluate(() => window.longest)) }
	await context.close()
}

/** Control: the same 100k-step trace handled on the page's own thread. */
report.traceOnMainThreadControl = await (async () => {
	const { context, page } = await openPage(port)
	const result = await page.evaluate(async (loop) => {
		const { createWasmBackend } = await import('/bench/backend.js')
		const backend = await createWasmBackend({ wasm: await WebAssembly.compileStreaming(fetch('/live/zevm.wasm')) })
		const rpc = (method, params) => JSON.parse(backend.rpc(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }))).result
		const to = '0x1212121212121212121212121212121212121212'
		rpc('anvil_setCode', [to, loop])
		const started = performance.now()
		const trace = rpc('debug_traceCall', [{ to, gas: '0x1ba8140' }, 'latest', { enableMemory: true }])
		return { steps: trace.structLogs.length, blockedMs: Math.round(performance.now() - started) }
	}, '0x62003a985b600190038060045700')
	await context.close()
	return result
})()

await check('the fork sample reads a local upstream fixture', async () => {
	const { context, page } = await openPage(port, '/guides/forking')
	await page.waitForSelector('[data-live]')
	const source = (await sourceOf(page, 0)).replace(/url: .*,/, `url: 'http://127.0.0.1:${port}/upstream',`)
	const run = await edit(page, 0, source.replace('// Local write', 'console.log(balance)\n  // Local write'))
	await context.close()
	assert.equal(run.ok, true, run.error?.message)
	assert.equal(run.logs[0].text, `${FIXTURE_BALANCE}n`)
})
await check('results recorded at build are readable without JavaScript', async () => {
	const { context, page } = await openPage(port, PAGE, { javaScriptEnabled: false })
	const text = await cellAt(page, 1).textContent()
	await context.close()
	assert.match(text, /2 checks passed.*42n = 42n/s)
})
await check('a sample can be run, edited and stepped with the keyboard alone', async () => {
	const { context, page } = await openPage(port)
	await page.waitForSelector('[data-live]')
	const cell = cellAt(page, 1)
	await cell.getByRole('button', { name: 'Edit' }).focus()
	await page.keyboard.press('Enter')
	await page.keyboard.press('Control+Enter')
	await cell.locator('.cell-status', { hasText: '2 of 2 checks passed' }).waitFor()
	await cell.getByRole('button', { name: /Step through eth_call/ }).focus()
	await page.keyboard.press('Enter')
	await page.locator('.step-view .current').waitFor()
	await page.keyboard.press('End')
	await page.locator('output', { hasText: 'Step 6 of 6, RETURN' }).waitFor()
	await context.close()
})
await check('a failed runtime download is reported and the page stays readable', async () => {
	const context = await browser.newContext()
	const page = await context.newPage()
	await page.route('**/zevm.wasm', (route) => route.abort())
	await page.goto(`http://127.0.0.1:${port}${PAGE}`)
	await cellAt(page, 1).getByRole('button', { name: 'Run' }).click()
	await cellAt(page, 1).locator('.cell-status', { hasText: 'could not be loaded' }).waitFor()
	await context.close()
})
await check('no horizontal page scroll at 360 px', async () => {
	const { context, page } = await openPage(port, PAGE, { viewport: { width: 360, height: 800 } })
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
	await context.close()
	assert.ok(overflow <= 0, `${overflow} px`)
})
if (vocsLive)
	await check('the same runtime works inside the Vocs site', async () => {
		const live = await serve(vocsLive)
		const { context, page } = await openPage(live.port)
		const errors = []
		page.on('pageerror', (error) => errors.push(error.message))
		await page.waitForSelector('[data-live]')
		const run = await nextRun(page, `document.querySelectorAll('[data-tevm-cell]')[1].querySelector('button.primary').click()`)
		const edited = await edit(page, 1, (await sourceOf(page, 1)).replace('42n', '43n'))
		await context.close()
		live.server.close()
		assert.equal(run.ok, true)
		assert.equal(edited.error.line, 17)
		assert.deepEqual(errors, [])
	})
server.close()

report.load = { candidate: {} }
report.firstRunMs = { candidate: {} }
if (vocs) report.load.vocs = {}
if (vocsLive) {
	report.load.vocsLive = {}
	report.firstRunMs.vocsLive = {}
}
for (const [name, link] of Object.entries(LINKS)) {
	report.load.candidate[name] = await measureLoad(dist, link)
	if (vocs) report.load.vocs[name] = await measureLoad(vocs, link)
	if (vocsLive) {
		report.load.vocsLive[name] = await measureLoad(vocsLive, link)
		report.firstRunMs.vocsLive[name] = await measureFirstRun(vocsLive, link)
	}
	report.firstRunMs.candidate[name] = await measureFirstRun(dist, link)
}
report.checks = checks
await browser.close()
console.log(JSON.stringify(report, null, 2))
process.exit(checks.every(({ ok }) => ok) ? 0 : 1)

async function longestFrame(page, forMs) {
	return page.evaluate(
		(duration) =>
			new Promise((done) => {
				const started = performance.now()
				let last = started
				let longest = 0
				const tick = (now) => {
					longest = Math.max(longest, now - last)
					last = now
					if (now - started > duration) done(longest)
					else requestAnimationFrame(tick)
				}
				requestAnimationFrame(tick)
			}),
		forMs,
	)
}
