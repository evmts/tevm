import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { clientWith, close, delay, exactWire, httpHarness, listen, post, rng } from './runtimeSupport.mjs'

const { createHttpHandler } = await import('../src/createHttpHandler.js')
const { createExpressMiddleware } = await import('../src/adapters/createExpressMiddleware.js')
const { createNextApiHandler } = await import('../src/adapters/createNextApiHandler.js')
const { createIpcServer } = await import('../src/createIpcServer.js')
const requestWire = '{"jsonrpc":"2.0","id":9007199254740993,"method":"eth_call","params":[]}'
const responseWire =
	' {"jsonrpc":"2.0","id":9007199254740993,"error":{"code":-32042,"message":"native Ω","data":{"raw":"0x00","n":9007199254740993}}} '

for (const factory of [createHttpHandler, createExpressMiddleware, createNextApiHandler]) {
	test(`${factory.name}: completed body survives multiple read deadlines during slow RPC`, {
		timeout: 5000,
	}, async (t) => {
		const received = []
		const server = await httpHarness(
			t,
			factory(
				clientWith(async (json) => {
					received.push(json)
					await delay(100)
					return responseWire
				}),
				{ requestTimeout: 20 },
			),
		)
		const response = await post(server, requestWire)
		assert.equal(response.status, 200)
		exactWire(response.body, responseWire)
		assert.deepEqual(received, [requestWire])
		// Reencoding would round both large integer fields; exact wire comparison detects this mutant.
		assert.notEqual(JSON.stringify(JSON.parse(responseWire)), responseWire.trim())
	})
}

test('HTTP: seeded opaque batches, malformed payloads, notifications and engine failures recover', {
	timeout: 10000,
}, async (t) => {
	const random = rng()
	const expected = new Map()
	const seen = []
	const server = await httpHarness(
		t,
		createHttpHandler(
			clientWith(async (json) => {
				seen.push(json)
				if (json === 'transport-failure') throw new Error('unavailable')
				assert.ok(expected.has(json))
				return expected.get(json)
			}),
		),
	)
	for (let i = 0; i < 128; i++) {
		const value = [{ jsonrpc: '2.0', id: i, method: `method_${random()}`, params: ['Ω', '\u0000', null] }]
		const body = i % 4 === 0 ? '{broken' : JSON.stringify(value)
		const wire = i % 7 === 0 ? null : responseWire
		expected.set(body, wire)
		const response = await post(server, body)
		assert.equal(response.status, wire === null ? 204 : 200)
		assert.equal(response.body, wire ?? '')
		if (i % 16 === 0) {
			const failure = await post(server, 'transport-failure')
			assert.equal(failure.status, 503)
			assert.deepEqual(JSON.parse(failure.body), {
				jsonrpc: '2.0',
				id: null,
				error: { code: -32603, message: 'Native engine unavailable' },
			})
		}
	}
	assert.equal(seen.length, 136)
})

test('HTTP: batch and byte limits reject before dispatch and next connection succeeds', async (t) => {
	const calls = []
	const server = await httpHarness(
		t,
		createHttpHandler(
			clientWith((json) => {
				calls.push(json)
				return responseWire
			}),
			{ maxBodySize: 128, maxBatchSize: 2 },
		),
	)
	for (const body of ['[1,2,3]', ' '.repeat(129), `"${'Ω'.repeat(64)}"`]) {
		const result = await post(server, body)
		assert.equal(result.status, 413)
		assert.equal(result.headers.connection, 'close')
	}
	for (const body of ['[1,2]', '[', '[]', '{}\0']) assert.equal((await post(server, body)).status, 200)
	assert.deepEqual(calls, ['[1,2]', '[', '[]', '{}\0'])
})

test('HTTP: total read deadline closes a trickling body without running RPC', { timeout: 5000 }, async (t) => {
	let calls = 0
	const server = await httpHarness(
		t,
		createHttpHandler(
			clientWith(() => {
				calls++
				return responseWire
			}),
			{ requestTimeout: 60 },
		),
	)
	await new Promise((resolve, reject) => {
		const req = request({ host: '127.0.0.1', port: server.address().port, method: 'POST', agent: false }, () =>
			reject(new Error('incomplete body unexpectedly answered')),
		)
		const interval = setInterval(() => req.write(' '), 10)
		req.on('error', (error) => {
			clearInterval(interval)
			assert.equal(error.code, 'ECONNRESET')
			resolve()
		})
		req.write('{')
	})
	assert.equal(calls, 0)
	assert.equal((await post(server, '{}')).status, 200)
	assert.equal(calls, 1)
})

async function ipcHarness(t, rpc, limits) {
	const directory = await mkdtemp(join(tmpdir(), 'tevm-rt-'))
	const path = join(directory, 'rpc.sock')
	const server = await listen(createIpcServer(clientWith(rpc), {}, limits), path)
	t.after(async () => {
		await close(server)
		await rm(directory, { recursive: true })
	})
	return path
}
async function exchange(path, chunks) {
	const socket = connect(path)
	socket.setTimeout(4000, () => socket.destroy(new Error('IPC test deadline')))
	await once(socket, 'connect')
	const received = []
	socket.on('data', (chunk) => received.push(chunk))
	const ended = once(socket, 'end')
	for (const chunk of chunks) {
		socket.write(chunk)
		await delay(1)
	}
	socket.end()
	await ended
	socket.destroy()
	return Buffer.concat(received).toString()
}

test('IPC: half-close drains slow queued replies, keeps exact wire and skips notification replies', {
	timeout: 6000,
}, async (t) => {
	const calls = []
	const frames = [requestWire, '{"jsonrpc":"2.0","method":"notify"}', '[{"id":2}]', '{"id":3}']
	const path = await ipcHarness(t, async (json) => {
		calls.push(json)
		await delay(35)
		return json === frames[1] ? null : responseWire
	})
	assert.equal(await exchange(path, [frames.join('')]), `${responseWire}\n`.repeat(3))
	assert.deepEqual(calls, frames)
})

test('IPC: generated UTF-8 partitions preserve frame dispatch and recover after engine failure', {
	timeout: 10000,
}, async (t) => {
	const random = rng(81)
	const calls = []
	const path = await ipcHarness(t, async (json) => {
		calls.push(json)
		if (json === '{"fail":true}') throw new Error('backend disconnected')
		return json
	})
	for (let round = 0; round < 32; round++) {
		const frames = Array.from({ length: 6 }, (_, i) =>
			JSON.stringify({ id: round * 6 + i, params: [`Ω😀${random()}`, 'a}][{\\"b'] }),
		)
		const bytes = Buffer.from(frames.join(''))
		const chunks = []
		for (let offset = 0; offset < bytes.length; ) {
			const size = 1 + (random() % 37)
			chunks.push(bytes.subarray(offset, offset + size))
			offset += size
		}
		assert.equal(await exchange(path, chunks), `${frames.join('\n')}\n`)
	}
	const socket = connect(path)
	await once(socket, 'connect')
	const stopped = once(socket, 'close')
	socket.write('{"fail":true}')
	await stopped
	assert.equal(await exchange(path, ['{"id":"recovered"}']), '{"id":"recovered"}\n')
	assert.equal(calls.length, 194)
})

test('IPC: per-frame limits allow coalesced traffic larger than limit', { timeout: 5000 }, async (t) => {
	const frame = '{"id":1}'
	let calls = 0
	const path = await ipcHarness(
		t,
		(json) => {
			calls++
			return json
		},
		{ maxMessageSize: Buffer.byteLength(frame) },
	)
	assert.equal(await exchange(path, [frame.repeat(256)]), `${frame}\n`.repeat(256))
	assert.equal(calls, 256)
	const socket = connect(path)
	await once(socket, 'connect')
	const stopped = once(socket, 'close')
	socket.write('{"oversized":true}')
	await stopped
	assert.equal(calls, 256)
	assert.equal(await exchange(path, [frame]), `${frame}\n`)
})

test('IPC: 1024-frame queue admits replies; blocked in-flight call makes overflow deterministic', {
	timeout: 6000,
}, async (t) => {
	let calls = 0
	let block = false
	let entered
	let release
	const started = new Promise((resolve) => {
		entered = resolve
	})
	const waiting = new Promise((resolve) => {
		release = resolve
	})
	const frame = '{"id":1}'
	const path = await ipcHarness(t, async (json) => {
		calls++
		if (block) {
			entered()
			await waiting
		}
		return json
	})
	assert.equal(await exchange(path, [frame.repeat(1024)]), `${frame}\n`.repeat(1024))
	assert.equal(calls, 1024)
	block = true
	const socket = connect(path)
	await once(socket, 'connect')
	const stopped = once(socket, 'close')
	socket.write(frame)
	await started
	socket.write(frame.repeat(1024))
	await stopped
	assert.equal(calls, 1025)
	release()
	block = false
	assert.equal(await exchange(path, [frame]), `${frame}\n`)
	assert.equal(calls, 1026)
})

test('IPC: server shutdown callback waits for in-flight RPC before resolving', { timeout: 5000 }, async (t) => {
	let release
	let started
	const entered = new Promise((resolve) => {
		started = resolve
	})
	const pending = new Promise((resolve) => {
		release = resolve
	})
	const directory = await mkdtemp(join(tmpdir(), 'tevm-stop-'))
	t.after(() => rm(directory, { recursive: true }))
	const path = join(directory, 'rpc.sock')
	const server = await listen(
		createIpcServer(
			clientWith(async () => {
				started()
				return pending
			}),
		),
		path,
	)
	const socket = connect(path)
	await once(socket, 'connect')
	socket.write('{"id":1}')
	await entered
	let closed = false
	const stopping = close(server).then(() => {
		closed = true
	})
	await delay(30)
	assert.equal(closed, false)
	release('{"jsonrpc":"2.0","id":1,"result":null}')
	await stopping
	assert.equal(closed, true)
	socket.destroy()
})
