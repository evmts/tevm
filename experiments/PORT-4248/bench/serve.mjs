// Static server for the experiment: brotli like the production CDN, one fixture page with every
// documentation sample, and a deterministic upstream JSON-RPC endpoint for the forking sample.
// usage: node bench/serve.mjs <samples.json> <runtimeDir> [builtSiteDir] [port]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { brotliCompressSync } from 'node:zlib'

const types = {
	'.js': 'text/javascript',
	'.wasm': 'application/wasm',
	'.css': 'text/css',
	'.html': 'text/html',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
}
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const mount = (env, react) =>
	`<link rel="stylesheet" href="/_tevm/live-samples.css"><script type="module">import { mountLiveSamples } from '/_tevm/live-samples.js'
globalThis.unmountLive = mountLiveSamples({ base: '/_tevm/', env: ${JSON.stringify(env)}, react: ${react} })</script>`

/** Upstream chain state the forking fixture serves. */
const upstream = ({ id, method }) => {
	const word = (hex) => `0x${hex.padStart(64, '0')}`
	const block = {
		number: '0x1312d00',
		hash: word('1'),
		parentHash: word('2'),
		timestamp: '0x665ba27f',
		gasLimit: '0x1c9c380',
		gasUsed: '0x0',
		baseFeePerGas: '0x1',
		miner: `0x${'0'.repeat(40)}`,
		mixHash: word('0'),
		stateRoot: word('3'),
		transactions: [],
		difficulty: '0x0',
	}
	const results = {
		eth_chainId: '0x1',
		eth_blockNumber: '0x1312d00',
		eth_getBlockByNumber: block,
		eth_getBalance: '0xde0b6b3a7640000',
		eth_getTransactionCount: '0x5',
		eth_getCode: '0x',
		eth_getStorageAt: word('0'),
	}
	return method in results
		? { jsonrpc: '2.0', id, result: results[method] }
		: { jsonrpc: '2.0', id, error: { code: -32601, message: `no fixture for ${method}` } }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * `link` shapes the shared connection as `{ kbps, rttMs }`. Browser throttling skips worker requests,
 * and the worker downloads most of the runtime, so the server does it.
 */
export const serve = async ({ samples, runtime, site, port = 0, link }) => {
	let pipe = Promise.resolve()
	const send = async (response, bytes) => {
		if (!link) return response.end(bytes)
		const chunkSize = 8192
		await sleep(link.rttMs)
		for (let at = 0; at < bytes.length; at += chunkSize) {
			const chunk = bytes.subarray(at, at + chunkSize)
			pipe = pipe.then(() => sleep((chunk.length * 8) / link.kbps)).then(() => response.write(chunk))
			await pipe
		}
		response.end()
	}
	// Compress ahead of time, as a CDN does, so no request pays for it.
	const compressed = new Map(
		readdirSync(runtime)
			.filter((name) => extname(name) in types)
			.map((name) => [`/_tevm/${name}`, brotliCompressSync(readFileSync(join(runtime, name)))]),
	)
	const upstreamCalls = []
	const env = {}
	const server = createServer(async (request, response) => {
		const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
		if (path === '/upstream') {
			const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
			if (request.method !== 'POST') return response.writeHead(204, cors).end()
			let body = ''
			for await (const chunk of request) body += chunk
			const call = JSON.parse(body)
			upstreamCalls.push(...[call].flat().map(({ method }) => method))
			const answer = Array.isArray(call) ? call.map(upstream) : upstream(call)
			return response.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(answer))
		}
		let body
		let type = 'text/html'
		if (path === '/fixture') {
			const blocks = samples.map(
				({ id, code }) => `<h2>${id}</h2><pre data-id="${id}" tabindex="0"><code>${escapeHtml(code)}</code></pre>`,
			)
			body = Buffer.from(
				`<!doctype html><html lang="en"><meta charset="utf-8"><title>Samples</title><main><h1>Samples</h1>${blocks.join('')}<h2>Shell</h2><pre>pnpm add tevm viem</pre></main>${mount(env, false)}`,
			)
		} else {
			const root = path.startsWith('/_tevm/') ? join(runtime, path.slice(7)) : site && join(site, path)
			const candidates = root ? [root, `${root}.html`, join(root, 'index.html')] : []
			const found = candidates.find((file) => existsSync(file) && statSync(file).isFile())
			if (!found) return response.writeHead(404).end('not found')
			type = types[extname(found)] ?? 'application/octet-stream'
			body = readFileSync(found)
			if (type === 'text/html') body = Buffer.from(body.toString().replace('</body>', `${mount(env, true)}</body>`))
		}
		if (!compressed.has(path)) compressed.set(path, brotliCompressSync(body))
		response.writeHead(200, {
			'content-type': type,
			'content-encoding': 'br',
			'cache-control': type === 'text/html' ? 'no-cache' : 'public, max-age=3600',
		})
		await send(response, compressed.get(path))
	})
	await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
	const origin = `http://127.0.0.1:${server.address().port}`
	env.MAINNET_RPC_URL = `${origin}/upstream`
	return { origin, upstreamCalls, close: () => server.closeAllConnections() ?? server.close() }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [samples, runtime, site, port] = process.argv.slice(2)
	const { origin } = await serve({
		samples: JSON.parse(readFileSync(samples, 'utf8')),
		runtime,
		site: site || undefined,
		port: Number(port ?? 4248),
	})
	console.log(`${origin}/fixture`)
}
