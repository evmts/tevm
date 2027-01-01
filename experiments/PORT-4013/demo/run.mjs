// Browser demo. Needs `bun` for bundling. `--check` runs it in headless Chromium
// (PORT4013_CHROMIUM=/path/to/chrome); otherwise it serves the page until stopped.
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startUpstream } from '../harness/setup.mjs'

const at = (name) => fileURLToPath(new URL(name, import.meta.url))
const out = join(mkdtempSync(join(process.env.PORT4013_TMP ?? tmpdir(), 'port-4013-')), 'page.js')
execFileSync('bun', ['build', at('page.mjs'), '--target=browser', '--outfile', out], { stdio: 'ignore' })
const up = await startUpstream()
await up.control({ rtt: 50, jitter: 20 })
const files = {
	'/': [at('index.html'), 'text/html'],
	'/page.js': [out, 'text/javascript'],
	'/zevm.wasm': [fileURLToPath(import.meta.resolve('@evmts/zevm/zevm.wasm')), 'application/wasm'],
}
const server = createServer(async (req, res) => {
	if (req.url === '/up.json') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(up))
	const file = files[req.url]
	if (!file) return res.writeHead(404).end()
	res.writeHead(200, { 'content-type': file[1] }).end(await readFile(file[0]))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/`
if (!process.argv.includes('--check')) console.log(url)
else {
	const { chromium } = await import('playwright-core')
	const browser = await chromium.launch({ executablePath: process.env.PORT4013_CHROMIUM })
	const page = await browser.newPage()
	page.on('pageerror', (e) => console.log('page error', e.message))
	await page.goto(url)
	await page.waitForFunction(() => globalThis.ready)
	for (let i = 0; i < 3; i++)
		for (const candidate of [false, true]) {
			await up.control({ rtt: 50, jitter: 20 })
			const { ms, result } = await page.evaluate(
				([u, c]) => globalThis.ask(u, c),
				[JSON.parse(JSON.stringify(up)), candidate],
			)
			const { http } = await up.control()
			console.log(
				JSON.stringify({
					browser: `chromium ${browser.version()}`,
					engine: candidate ? 'hybrid' : 'original',
					ms,
					trips: http,
					answer: BigInt(result.slice(0, 66)).toString(),
				}),
			)
		}
	await up.control({ rtt: 50, jitter: 20 })
	await page.click('#go')
	await page.waitForFunction(() => document.querySelectorAll('#rows tr').length === 2)
	console.log(JSON.stringify({ rows: await page.locator('#rows').innerText() }))
	await browser.close()
	server.close()
	up.stop()
}
