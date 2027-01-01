// A real ZEVM node behind HTTP in its own process, with injected latency and request accounting.
// `x_*` methods are harness controls. Requests with `x-oracle: 1` bypass latency and accounting.
import http from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { NativeNode } from '@evmts/zevm'

const node = new NativeNode({ chainId: 31337 })
let latency = 0
let down = false
/** @type {Set<string>} */
let disabled = new Set()
let stats = { http: 0, calls: 0, bytesOut: 0, computeMs: 0, methods: {} }
const controls = {
	x_latency: ([ms]) => (latency = ms),
	x_down: ([value]) => (down = value),
	x_disable: ([methods]) => (disabled = new Set(methods)).size,
	x_stats: () => {
		const out = stats
		stats = { http: 0, calls: 0, bytesOut: 0, computeMs: 0, methods: {} }
		return out
	},
}
const answer = (request, oracle) => {
	const { id, method, params = [] } = request
	if (controls[method]) return { jsonrpc: '2.0', id, result: controls[method](params) }
	if (!oracle) {
		stats.calls++
		stats.methods[method] = (stats.methods[method] ?? 0) + 1
		if (disabled.has(method)) return { jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } }
	}
	const start = performance.now()
	const result = JSON.parse(node.rpc(JSON.stringify(request)))
	if (!oracle) stats.computeMs += performance.now() - start
	return result
}
const server = http.createServer(async (req, res) => {
	let body = ''
	for await (const chunk of req) body += chunk
	const parsed = JSON.parse(body)
	const oracle = req.headers['x-oracle'] === '1'
	if (!oracle) {
		stats.http++
		await sleep(latency / 2)
		if (down) return req.socket.destroy()
	}
	const out = JSON.stringify(Array.isArray(parsed) ? parsed.map((r) => answer(r, false)) : answer(parsed, oracle))
	if (!oracle) {
		stats.bytesOut += out.length
		await sleep(latency / 2)
	}
	res.setHeader('content-type', 'application/json')
	res.end(out)
})
server.listen(0, '127.0.0.1', () => process.send?.({ port: server.address().port }))
process.on('disconnect', () => process.exit(0))
