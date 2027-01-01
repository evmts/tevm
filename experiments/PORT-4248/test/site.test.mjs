// The enhancer against a real build of sites/core: Vocs markup, highlighting and client-side routing.
// env: SAMPLES, RUNTIME, SITE (static output of `vocs build` in sites/core), SHOTS (optional directory)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { serve } from '../bench/serve.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const { SAMPLES, RUNTIME, SITE, SHOTS } = process.env

test('every sample on every built page runs in place, before and after client-side navigation', async (t) => {
	const samples = JSON.parse(readFileSync(SAMPLES, 'utf8'))
	const host = await serve({ samples, runtime: RUNTIME, site: SITE })
	const browser = await chromium.launch()
	t.after(async () => {
		await browser.close()
		host.close()
	})
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	const runAll = async () => {
		const lives = page.locator('.tevm-live')
		await lives.first().waitFor()
		await page.waitForTimeout(500)
		const count = await lives.count()
		for (let i = 0; i < count; i++) {
			await lives.nth(i).getByRole('button', { name: /^Run/ }).click()
			const status = lives.nth(i).locator('.tevm-live__status', { hasText: /Passed|Failed/ })
			await status.waitFor({ timeout: 30_000 })
			assert.match(await status.textContent(), /^Passed/, page.url())
		}
		return count
	}
	for (const name of new Set(samples.map((sample) => sample.page))) {
		await page.goto(`${host.origin}/${name === 'index' ? '' : name}`)
		const expected = samples.filter((sample) => sample.page === name).length
		// The landing page also shows one hand-written excerpt outside a Markdown fence.
		assert.equal(await runAll(), name === 'index' ? expected + 1 : expected, name)
		if (SHOTS && name === 'getting-started') await page.screenshot({ path: join(SHOTS, 'core.png'), fullPage: true })
	}
	await page.goto(`${host.origin}/guides/actions`)
	await page.locator('.tevm-live').first().waitFor()
	await page.evaluate(() => {
		globalThis.sameDocument = true
	})
	await page.locator('a[href="/guides/state-manager"]:visible').first().click()
	await page.waitForURL('**/guides/state-manager')
	await page.getByRole('heading', { level: 1, name: /State/ }).waitFor()
	assert.equal(await page.evaluate(() => globalThis.sameDocument), true, 'navigation reloaded the document')
	assert.equal(await runAll(), samples.filter((sample) => sample.page === 'guides/state-manager').length)
	assert.deepEqual(errors, [])
})
