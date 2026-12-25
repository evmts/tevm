/** Static server with gzip. `/upstream` is a small JSON-RPC fixture for the fork sample. usage: node serve.mjs <dir> <port> */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.json': 'application/json',
}
export const FIXTURE_BALANCE = 123_456_789n
const word = (value) => `0x${value.toString(16).padStart(64, '0')}`
const upstream = ({ method, id }) => {
	const block = {
		number: '0x1312d00',
		hash: word(1n),
		parentHash: word(0n),
		timestamp: '0x665ba27f',
		gasLimit: '0x1c9c380',
		gasUsed: '0x0',
		baseFeePerGas: '0x7',
		miner: `0x${'0'.repeat(40)}`,
		difficulty: '0x0',
		mixHash: word(0n),
		stateRoot: word(2n),
		transactions: [],
	}
	const results = {
		eth_chainId: '0x1',
		eth_blockNumber: block.number,
		eth_getBalance: `0x${FIXTURE_BALANCE.toString(16)}`,
		eth_getTransactionCount: '0x0',
		eth_getCode: '0x',
		eth_getStorageAt: word(0n),
		eth_getBlockByNumber: block,
	}
	return method in results
		? { jsonrpc: '2.0', id, result: results[method] }
		: { jsonrpc: '2.0', id, error: { code: -32601, message: `The fixture does not implement ${method}` } }
}

/** `link` models one shared connection: a delay per request, then a fixed byte rate across all of them. */
export const serve = (directory, port = 0, link) => {
	let pipeFreeAt = 0
	const send = (response, body) => {
		if (!link) return response.end(body)
		const start = Math.max(performance.now() + link.latencyMs, pipeFreeAt)
		pipeFreeAt = start + body.length / link.bytesPerMs
		setTimeout(() => response.end(body), pipeFreeAt - performance.now())
	}
	const root = resolve(directory)
	const cache = new Map()
	const server = createServer((request, response) => {
		const { pathname } = new URL(request.url, 'http://localhost')
		if (pathname === '/upstream') {
			const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' }
			if (request.method === 'OPTIONS') return response.writeHead(204, headers).end()
			let body = ''
			request.on('data', (chunk) => {
				body += chunk
			})
			request.on('end', () => {
				const call = JSON.parse(body)
				response.writeHead(200, headers).end(JSON.stringify(Array.isArray(call) ? call.map(upstream) : upstream(call)))
			})
			return
		}
		let file = join(root, normalize(decodeURIComponent(pathname)))
		if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
		else if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`
		if (!file.startsWith(root) || !existsSync(file)) return response.writeHead(404).end('Not found')
		if (!cache.has(file)) cache.set(file, gzipSync(readFileSync(file)))
		const type = TYPES[extname(file)] ?? 'application/octet-stream'
		send(response.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip' }), cache.get(file))
	})
	return new Promise((done) => server.listen(port, '127.0.0.1', () => done({ server, port: server.address().port })))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { port } = await serve(process.argv[2] ?? 'dist', Number(process.argv[3] ?? 4247))
	console.log(`http://127.0.0.1:${port}`)
}
