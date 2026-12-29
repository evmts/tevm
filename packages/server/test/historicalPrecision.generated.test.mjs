import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createRpcConnection } from '../src/internal/createRpcConnection.js'
import { clientWith, close, httpHarness, listen, post } from './runtimeSupport.mjs'

const { createHttpHandler } = await import('../src/createHttpHandler.js')

import { createIpcServer } from '../src/createIpcServer.js'

const host = '{"jsonrpc":"2.0","id":"host","method":"eth_unsubscribe","params":["absent"]}'
const hostReply = '{"jsonrpc":"2.0","id":"host","result":false}'
const tokens = [
	'9007199254740993',
	'-9007199254740993',
	'1.0000000000000001',
	'1e400',
	'1e-400',
	'-0',
	'0.00000000000000000000001',
	'9.99E+99',
]
function vector(i) {
	const n = tokens[i % tokens.length]
	const raw = `{"jsonrpc":"2.0","id":${n},"method":"native","params":[${n},{"nested":[${n}],"text":"Ω\\"[,]"}]}`
	const reply = `{"jsonrpc":"2.0","id":${n},"error":{"code":-32042,"message":"native","data":{"n":${n},"nested":[${n}]}}}`
	return { raw, reply }
}

test('precision: 512 generated mixed batches preserve numeric tokens, chunk positions and duplicate IDs', async () => {
	for (let i = 0; i < 512; i++) {
		const { raw, reply } = vector(i)
		const calls = [],
			sent = []
		const connection = createRpcConnection(
			{
				rpc: async (wire) => {
					calls.push(wire)
					return i % 2 ? reply : `[${reply},${reply}]`
				},
				request: async () => {
					throw Error('unexpected')
				},
			},
			(wire) => sent.push(wire),
		)
		try {
			await connection.rpc(`[${raw},${raw},${host},${raw}]`)
			assert.deepEqual(calls, [`[${raw},${raw}]`, `[${raw}]`])
			const replies = i % 2 ? [reply, hostReply, reply] : [reply, reply, hostReply, reply, reply]
			assert.deepEqual(sent, [`[${replies.join(',')}]`])
			assert.doesNotThrow(() => JSON.parse(sent[0]))
			if (i % tokens.length < 5) assert.notEqual(JSON.stringify(JSON.parse(raw)), raw)
		} finally {
			await connection.close()
		}
	}
})

test('precision compatibility: host sentinels, duplicate keys, malformed forwarding and notifications', async () => {
	const calls = [],
		sent = []
	const connection = createRpcConnection(
		{
			rpc: async (wire) => {
				calls.push(wire)
				return null
			},
			request: async () => {
				throw Error('unexpected')
			},
		},
		(wire) => sent.push(wire),
	)
	try {
		for (const raw of [
			'{broken eth_unsubscribe',
			'{"method":"eth_unsubscribe","params":[]}',
			'[{"jsonrpc":"2.0","method":"eth_unsubscribe"}]',
		]) {
			await connection.rpc(raw)
			assert.equal(calls.at(-1), raw)
		}
		// Host ID and dispatch semantics remain ordinary JSON.parse; native duplicate keys remain last-key-wins.
		await connection.rpc(
			`[{"jsonrpc":"2.0","id":1,"id":2,"method":"native","params":[{"rawJSON":"9007199254740993"}]},${host}]`,
		)
		assert.equal(calls.at(-1), '[{"jsonrpc":"2.0","id":2,"method":"native","params":[{"rawJSON":"9007199254740993"}]}]')
		assert.deepEqual(sent, [`[${hostReply}]`])
		await connection.rpc('{"jsonrpc":"2.0","id":9007199254740993,"method":"eth_unsubscribe","params":["absent"]}')
		assert.equal(sent.at(-1), '{"jsonrpc":"2.0","id":9007199254740992,"result":false}')
	} finally {
		await connection.close()
	}
})

test('precision: real HTTP body -> connection and real IPC mixed-batch round trips', { timeout: 15000 }, async (t) => {
	const calls = []
	const { raw, reply } = vector(0)
	const engine = {
		rpc: async (wire) => {
			calls.push(wire)
			return `[${reply}]`
		},
		request: async () => {
			throw Error('unexpected')
		},
	}
	const connections = []
	const httpClient = clientWith(async (wire) => {
		let response = null
		const c = createRpcConnection(engine, (value) => {
			response = value
		})
		connections.push(c)
		await c.rpc(wire)
		return response
	})
	const server = await httpHarness(t, createHttpHandler(httpClient))
	const dir = await mkdtemp(join(tmpdir(), 'precision-'))
	const path = join(dir, 'rpc.sock')
	const ipc = await listen(createIpcServer({ transport: { tevm: engine } }), path)
	try {
		for (let i = 0; i < 32; i++) {
			const body = `[${raw},${host},${raw}]`
			const expected = `[${reply},${hostReply},${reply}]`
			const response = await post(server, body)
			assert.equal(response.status, 200)
			assert.equal(response.body, expected)
			const socket = connect(path)
			socket.setTimeout(3000, () => socket.destroy(Error('IPC deadline')))
			let output = ''
			socket.setEncoding('utf8').on('data', (data) => {
				output += data
			})
			const ended = once(socket, 'end')
			await once(socket, 'connect')
			// Deliberate fragmentation includes numeric token and UTF8 boundaries.
			for (const byte of Buffer.from(body)) socket.write(Buffer.from([byte]))
			socket.end()
			await ended
			assert.equal(output.trim(), expected)
		}
		assert.equal(calls.length, 128)
		assert.ok(calls.every((wire) => wire === `[${raw}]`))
	} finally {
		for (const c of connections) await c.close()
		await close(ipc)
		await rm(dir, { recursive: true, force: true })
	}
})

test('precision: 10000 mixed native items retain tokens within bounded execution', { timeout: 15000 }, async () => {
	const { raw, reply } = vector(0)
	let calls = 0
	const sent = []
	const connection = createRpcConnection(
		{
			rpc: async (wire) => {
				calls++
				assert.equal(wire, `[${Array(5000).fill(raw).join(',')}]`)
				return `[${Array(5000).fill(reply).join(',')}]`
			},
			request: async () => {},
		},
		(wire) => sent.push(wire),
	)
	try {
		await connection.rpc(`[${Array(5000).fill(raw).join(',')},${host},${Array(5000).fill(raw).join(',')}]`)
		assert.equal(calls, 2)
		assert.equal(sent[0], `[${Array(5000).fill(reply).join(',')},${hostReply},${Array(5000).fill(reply).join(',')}]`)
	} finally {
		await connection.close()
	}
})

test('precision compatibility: escaped host methods, invalid host ID sentinels and native backend malformed replies', async () => {
	const native = [],
		sent = []
	let backendReply = 'null'
	const connection = createRpcConnection(
		{
			rpc: async (wire) => {
				native.push(wire)
				return backendReply
			},
			request: async () => {
				throw Error('unexpected filter')
			},
		},
		(wire) => sent.push(wire),
	)
	try {
		const sentinel =
			'{"jsonrpc":"2.0","id":1,"method":"native","params":[{"rawJSON":"1e400","source":"9007199254740993","__proto__":{"n":9007199254740993},"toJSON":"not a function"}]}'
		const escapedHost = host.replace('eth_unsubscribe', 'eth_\\u0075nsubscribe')
		await connection.rpc(`[${sentinel},${escapedHost}]`)
		assert.equal(native[0], `[${sentinel}]`)
		assert.equal(sent[0], `[null,${hostReply}]`)
		await connection.rpc('[{"jsonrpc":"2.0","id":{"rawJSON":"1e400"},"method":"eth_unsubscribe","params":["absent"]}]')
		assert.equal(sent.at(-1), '[{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}]')
		assert.equal(native.length, 1)
		backendReply = '{broken'
		const count = sent.length
		await assert.rejects(connection.rpc(`[${sentinel},${host}]`), SyntaxError)
		assert.equal(sent.length, count)
		backendReply = null
		await connection.rpc(`[${sentinel},${host}]`)
		assert.equal(sent.at(-1), `[${hostReply}]`)
	} finally {
		await connection.close()
	}
})
