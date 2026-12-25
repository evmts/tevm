#!/usr/bin/env node
// usage: node browser.mjs <portal dist dir> <prove.html> <diff file> [runs] [screenshot prefix]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'
import { gzipSync } from 'node:zlib'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright')
const [portal, page, diffPath, runs = '7', shots] = process.argv.slice(2)
const diff = readFileSync(diffPath, 'utf8')
const mime = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
}
const server = createServer((req, res) => {
	const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
	try {
		const file = path === '/prove.html' ? page : join(portal, path === '/' ? 'index.html' : path)
		const type = mime[extname(file)] ?? 'application/octet-stream'
		const body = readFileSync(file)
		const zip = type.startsWith('text') || type.includes('svg')
		res
			.writeHead(200, { 'content-type': type, ...(zip ? { 'content-encoding': 'gzip' } : {}) })
			.end(zip ? gzipSync(body, { level: 9 }) : body)
	} catch {
		res.writeHead(404).end()
	}
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch()
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1]

const load = async (path, ready, throttle) => {
	const context = await browser.newContext()
	const tab = await context.newPage()
	const cdp = await context.newCDPSession(tab)
	await cdp.send('Network.enable')
	let bytes = 0
	cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength))
	if (throttle) {
		await cdp.send('Network.emulateNetworkConditions', {
			offline: false,
			latency: 150,
			downloadThroughput: 200_000,
			uploadThroughput: 93_750,
		})
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
	}
	const start = performance.now()
	await tab.goto(base + path, { waitUntil: 'commit' })
	await tab.waitForSelector(ready, { state: 'attached' })
	const ms = performance.now() - start
	await tab.waitForLoadState('networkidle')
	return { context, tab, ms, bytes }
}
const out = {}
for (const [name, path, ready] of [
	['portal', '/', '#factory'],
	['candidate', '/prove.html', 'html[data-ready]'],
]) {
	for (const throttle of [false, true]) {
		const samples = []
		let bytes
		for (let i = 0; i < Number(runs); i++) {
			const r = await load(path, ready, throttle)
			samples.push(r.ms)
			bytes = r.bytes
			await r.context.close()
		}
		out[`${name}${throttle ? ' slow link, 4x CPU' : ''}`] = {
			bytes,
			'median ms to usable': Math.round(median(samples)),
			min: Math.round(Math.min(...samples)),
			max: Math.round(Math.max(...samples)),
		}
	}
}
console.table(out)

// The task itself, on both pages.
const old = await load('/', '#factory', false)
const portalText = await old.tab.evaluate(() => document.body.textContent)
console.log(
	'portal: inputs that accept a change =',
	await old.tab.locator('textarea, input').count(),
	'| names any test file =',
	/\.spec\.|\.test\./.test(portalText),
)
await old.context.close()

const { context, tab } = await load('/prove.html', 'html[data-ready]', false)
const errors = []
tab.on('pageerror', (e) => errors.push(e.message))
tab.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await context.setOffline(true)
const requests = []
tab.on('request', (r) => requests.push(r.url()))
await tab.fill('#change', diff)
await tab.waitForSelector('#result pre')
console.log('candidate, offline:', await tab.textContent('#status'))
const latency = await tab.evaluate(async (text) => {
	// Input event to finished DOM, minus nothing: includes the 60 ms typing debounce.
	const input = document.getElementById('change')
	const times = []
	for (let i = 0; i < 15; i++) {
		document.getElementById('result').replaceChildren()
		input.value = text
		const start = performance.now()
		const drawn = new Promise((done) =>
			new MutationObserver((_, o) => {
				o.disconnect()
				done()
			}).observe(document.getElementById('result'), {
				childList: true,
			}),
		)
		input.dispatchEvent(new Event('input'))
		await drawn
		times.push(performance.now() - start)
	}
	return times.sort((a, b) => a - b)[7]
}, diff)
console.log(`paste to plan, ${diff.length} byte diff: median ${latency.toFixed(1)} ms including the 60 ms debounce`)
if (shots) await tab.screenshot({ path: `${shots}-wide.png` })

// Hostile text stays text.
await tab.fill('#change', 'a/<img src=x onerror=alert(1)>.js\n<b>x</b>')
await tab.waitForTimeout(150)
assert.equal(await tab.locator('#result img, #result b').count(), 0)
await tab.fill('#change', 'no such thing')
await tab.waitForTimeout(150)
assert.match(await tab.textContent('#status'), /No change recognized/)

// Keyboard only: tab into the box, type a name, reach a copy button.
await tab.fill('#change', '')
await tab.focus('#change')
await tab.keyboard.type('createZevmEngine')
await tab.waitForSelector('#result pre')
for (let i = 0; i < 3; i++) await tab.keyboard.press('Tab')
assert.match(await tab.evaluate(() => document.activeElement.getAttribute('aria-label') ?? ''), /^Copy: /)
assert.deepEqual(requests, [])
assert.deepEqual(errors, [])

// A shared link reproduces the plan.
await context.setOffline(false)
const linked = await context.newPage()
await linked.goto(`${base}/prove.html#q=${encodeURIComponent('BaseError')}`)
await linked.waitForSelector('#result pre')
await linked.setViewportSize({ width: 360, height: 740 })
assert.ok(
	await linked.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
	'no sideways scroll at 360px',
)
if (shots) await linked.screenshot({ path: `${shots}-narrow.png` })

// Without JavaScript the package suites are still there; the portal has nothing.
const plain = await browser.newContext({ javaScriptEnabled: false })
for (const path of ['/', '/prove.html']) {
	const p = await plain.newPage()
	await p.goto(base + path)
	console.log(`no JavaScript ${path}: runnable commands =`, await p.locator('code').count())
}
console.log('browser checks passed')
await browser.close()
server.close()
