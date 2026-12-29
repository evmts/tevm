import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { registerHooks } from 'node:module'

// Resolve the workspace error class to production source; no substitute implementation.
registerHooks({
	resolve(specifier, context, next) {
		if (specifier === '@tevm/errors')
			return { url: new URL('../../errors/src/ethereum/BaseError.js', import.meta.url).href, shortCircuit: true }
		return next(specifier, context)
	},
})
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
export const clientWith = (rpc) => ({
	transport: {
		tevm: {
			rpc,
			request: async () => {
				throw new Error('unexpected subscription request')
			},
		},
	},
})
export async function listen(server, path) {
	server.listen(path ?? { host: '127.0.0.1', port: 0 })
	await once(server, 'listening')
	return server
}
export async function close(server) {
	await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}
export async function httpHarness(t, handler) {
	const server = await listen(createServer(handler))
	t.after(() => close(server))
	return server
}
export function post(server, body, options = {}) {
	return new Promise((resolve, reject) => {
		const req = request(
			{ host: '127.0.0.1', port: server.address().port, method: 'POST', agent: false, ...options },
			(res) => {
				const chunks = []
				res.on('data', (chunk) => chunks.push(chunk))
				res.on('end', () =>
					resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString(), headers: res.headers }),
				)
				res.on('error', reject)
			},
		)
		req.setTimeout(4000, () => req.destroy(new Error('test request deadline')))
		req.on('error', reject)
		req.end(body)
	})
}
export function rng(seed = 0x51f15e) {
	return () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		return seed
	}
}
export function exactWire(actual, expected) {
	assert.equal(actual, expected)
	assert.equal(JSON.stringify(JSON.parse(actual)), JSON.stringify(JSON.parse(expected)))
}
