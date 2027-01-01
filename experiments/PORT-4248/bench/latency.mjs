// Click-to-verified-result latency in Chromium.
// usage: node bench/latency.mjs <samples.json> <runtimeDir> [repetitions]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { serve } from './serve.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const [file, runtime, repetitions = '9'] = process.argv.slice(2)
const samples = JSON.parse(readFileSync(file, 'utf8')).filter(({ id }) => !id.startsWith('guides/forking'))
const target = 'getting-started#2'
const position = samples.findIndex(({ id }) => id === target)
const stats = (values) => {
	const sorted = values.toSorted((a, b) => a - b)
	const at = (q) => Math.round(sorted[Math.ceil(q * sorted.length) - 1])
	return { n: sorted.length, median: at(0.5), p95: at(0.95), max: at(1) }
}
/** Real DOM click to the rendered pass line, with no hover beforehand. */
const click = (page, index) =>
	page.evaluate(
		(i) =>
			new Promise((resolve) => {
				const live = document.querySelectorAll('.tevm-live')[i]
				const status = live.querySelector('[role=status]')
				const started = performance.now()
				new MutationObserver(() => {
					if (/Passed|Failed/.test(status.textContent))
						resolve({ ms: performance.now() - started, text: status.textContent })
				}).observe(status, { childList: true, characterData: true, subtree: true })
				live.querySelector('button').click()
			}),
		index,
	)

const browser = await chromium.launch()
const report = { browser: browser.version(), sample: target }
for (const [name, link, count] of [
	['local', undefined, Number(repetitions)],
	['10 Mbit/s, 40 ms RTT', { kbps: 10_000, rttMs: 40 }, Number(repetitions)],
	['1.6 Mbit/s, 150 ms RTT', { kbps: 1_600, rttMs: 150 }, Math.min(5, Number(repetitions))],
]) {
	const host = await serve({ samples, runtime, link })
	const cold = []
	const warm = []
	const immediate = []
	for (let i = 0; i < count; i++) {
		const context = await browser.newContext()
		const page = await context.newPage()
		await page.goto(`${host.origin}/fixture`)
		await page.locator('.tevm-live').first().waitFor()
		const first = await click(page, position)
		if (!first.text.startsWith('Passed')) throw new Error(first.text)
		cold.push(first.ms)
		// Straight after a run the next worker is still booting; a reader who pauses finds it ready.
		immediate.push((await click(page, position)).ms)
		for (let j = 0; j < samples.length; j++) {
			await page.waitForTimeout(400)
			const next = await click(page, j)
			if (!next.text.startsWith('Passed')) throw new Error(`${samples[j].id}: ${next.text}`)
			warm.push(next.ms)
		}
		await context.close()
	}
	report[name] = { cold: stats(cold), immediateRerun: stats(immediate), warmAcrossSamples: stats(warm) }
	host.close()
}
await browser.close()
console.log(JSON.stringify(report, null, 1))
