// This harness runs outside the clean consumer. Resolve the browser bundle exclusively from cwd.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
async function bundled(build, cwd, source) {
	const bundle = await build({
		stdin: { contents: "import {simulate} from './consumer-simulation.mjs';" + source, resolveDir: cwd },
		write: false,
		bundle: true,
		platform: 'browser',
		format: 'esm',
		external: ['./zevm.wasm'],
	})
	return bundle.outputFiles[0].contents
}

async function browserWorker(chromium, script, wasm) {
	const server = createServer((req, res) => {
		if (req.url === '/probe.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(script)
		if (req.url === '/zevm.wasm') return res.writeHead(200, { 'Content-Type': 'application/wasm' }).end(wasm)
		res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html></html>')
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	let browser
	try {
		browser = await chromium.launch({ headless: true })
		const page = await browser.newPage()
		await page.goto('http://127.0.0.1:' + server.address().port)
		const result = await page.evaluate(
			() =>
				new Promise((resolve, reject) => {
					const worker = new Worker('/probe.js', { type: 'module' })
					worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data))
					worker.onerror = (event) => reject(new Error(event.message))
					setTimeout(() => reject(new Error('browser worker timeout')), 30000)
				}),
		)
		return { ...result, version: browser.version() }
	} finally {
		await browser?.close()
		server.close()
	}
}

async function edgeWorker(binary, cwd, script, wasm) {
	writeFileSync(join(cwd, 'edge.mjs'), script)
	writeFileSync(join(cwd, 'zevm.wasm'), wasm)
	writeFileSync(
		join(cwd, 'worker.capnp'),
		`using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
 services = [(name = "probe", worker = (compatibilityDate = "2026-12-01",
 modules = [(name = "edge.mjs", esModule = embed "edge.mjs"),
            (name = "zevm.wasm", wasm = embed "zevm.wasm")]))],
 sockets = [(name = "http", address = "127.0.0.1:0", http = (), service = "probe")]
);`,
	)
	const child = spawn(binary, ['serve', 'worker.capnp', '--control-fd=1'], {
		cwd,
		env: { PATH: process.env.PATH },
		stdio: ['ignore', 'pipe', 'inherit'],
	})
	const lines = createInterface({ input: child.stdout })
	try {
		const abort = AbortSignal.timeout(30000)
		const [event] = await Promise.race([
			once(lines, 'line', { signal: abort }),
			once(child, 'exit', { signal: abort }).then(([code]) => {
				throw new Error('workerd exited ' + code)
			}),
		])
		const { port } = JSON.parse(event)
		assert.ok(Number.isInteger(port) && port > 0)
		const res = await fetch('http://127.0.0.1:' + port, { signal: abort })
		assert.equal(res.status, 200)
		return { ...(await res.json()), wasmSha256: digest(readFileSync(join(cwd, 'zevm.wasm'))) }
	} finally {
		lines.close()
		child.kill()
	}
}

export async function verifyHosts(cwd, tools, wasmFile, expected) {
	const require = createRequire(join(tools, 'package.json'))
	const { build } = require('esbuild')
	const { chromium } = require('playwright')
	const wasm = readFileSync(wasmFile)
	assert.equal(digest(wasm), expected.wasmSha256)
	const worker = await bundled(
		build,
		cwd,
		`
		try {
			const wasm = await (await fetch('/zevm.wasm')).arrayBuffer()
			const wasmSha256 = new Uint8Array(await crypto.subtle.digest('SHA-256', wasm)).toHex()
			postMessage({ ...await simulate(wasm), wasmSha256 })
		} catch (error) { postMessage({ error: error.message }) }`,
	)
	const edge = await bundled(
		build,
		cwd,
		`
		import wasm from './zevm.wasm'
		export default { async fetch() { return Response.json(await simulate(wasm)) } }`,
	)
	const browser = await browserWorker(chromium, worker, wasm)
	const cloudflare = await edgeWorker(require.resolve('@cloudflare/workerd-linux-64/bin/workerd'), cwd, edge, wasm)
	for (const result of [browser, cloudflare]) {
		for (const key of ['child', 'slot', 'inline', 'wasmSha256']) assert.equal(result[key], expected[key], key)
	}
	return { browser, cloudflare }
}
