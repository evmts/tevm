// Runs a real TEVM server and a loopback proxy that adds latency and faults. Usage: node server.mjs <plain|flight>
import { once } from 'node:events'
import http from 'node:http'
import { createMemoryClient } from '@tevm/memory-client'
import { createServer } from '@tevm/server'
import { createFlightEngine } from '../src/index.js'

const local = createMemoryClient()
await local.tevmReady()
const engine = local.transport.tevm
const tevm = process.argv[2] === 'flight' ? createFlightEngine(engine) : engine
const server = createServer({ transport: { tevm } }).listen(0, '127.0.0.1')
await once(server, 'listening')

const network = { delay: 0, loseResponseEvery: 0, loseRequestEvery: 0 }
let posts = 0
let received = 0
let sent = 0
const wait = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : undefined)
const agent = new http.Agent({ keepAlive: true })
const proxy = http
	.createServer(async (req, res) => {
		const chunks = []
		for await (const chunk of req) chunks.push(chunk)
		const body = Buffer.concat(chunks)
		const post = ++posts
		received += body.length
		await wait(network.delay / 2)
		if (network.loseRequestEvery && post % network.loseRequestEvery === 0) return void req.socket.destroy()
		const upstream = http.request(
			{
				port: server.address().port,
				host: '127.0.0.1',
				method: 'POST',
				agent,
				headers: { 'content-type': 'application/json', 'content-length': body.length },
			},
			async (response) => {
				const parts = []
				for await (const part of response) parts.push(part)
				await wait(network.delay / 2)
				if (network.loseResponseEvery && post % network.loseResponseEvery === 0) return void req.socket.destroy()
				const payload = Buffer.concat(parts)
				sent += payload.length
				res.writeHead(response.statusCode, { 'content-type': 'application/json' }).end(payload)
			},
		)
		upstream.on('error', () => req.socket.destroy())
		upstream.end(body)
	})
	.listen(0, '127.0.0.1')
await once(proxy, 'listening')

process.on('message', (message) => {
	Object.assign(network, message)
	const stats = { posts, received, sent }
	posts = received = sent = 0
	process.send({ stats })
})
process.send({ port: proxy.address().port, direct: server.address().port })
