import assert from 'node:assert/strict'
import test from 'node:test'
import { guardNulBytes } from '../../node/src/guardNulBytes.js'
import { clientWith, httpHarness, post } from './runtimeSupport.mjs'

const { createHttpHandler } = await import('../src/createHttpHandler.js')

test('HTTP to production NUL guard: raw NUL on wire rejects complete valid prefixes and every request position', {
	timeout: 10000,
}, async (t) => {
	const dispatched = []
	const guarded = guardNulBytes((wire) => {
		dispatched.push(wire)
		return '{"jsonrpc":"2.0","id":1,"result":"0x00"}'
	})
	const server = await httpHarness(t, createHttpHandler(clientWith(guarded)))
	const input = '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":["Ω😀"]}'
	for (let position = 0; position <= input.length; position++) {
		const wire = `${input.slice(0, position)}\0${input.slice(position)}`
		const reply = await post(server, wire)
		assert.equal(reply.status, 200)
		assert.equal(reply.body, '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}')
	}
	assert.deepEqual(dispatched, [])
	const escaped = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: ['\0'] })
	assert.equal((await post(server, escaped)).body, '{"jsonrpc":"2.0","id":1,"result":"0x00"}')
	assert.deepEqual(dispatched, [escaped])
})
