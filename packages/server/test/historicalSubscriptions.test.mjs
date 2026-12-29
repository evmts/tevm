import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createIpcServer } from '../src/createIpcServer.js'
import { createJsonRpcFrameExtractor } from '../src/internal/extractJsonRpcFrames.js'
import { close, delay, listen } from './runtimeSupport.mjs'

async function until(predicate) {
	const deadline = Date.now() + 3000
	while (!predicate()) {
		if (Date.now() > deadline) throw Error('subscription test deadline')
		await delay(5)
	}
}
async function harness(t, request) {
	const dir = await mkdtemp(join(tmpdir(), 'sub-history-'))
	const path = join(dir, 'rpc.sock')
	const server = await listen(
		createIpcServer({
			transport: {
				tevm: {
					request,
					rpc: async () => {
						throw Error('unexpected native rpc')
					},
				},
			},
		}),
		path,
	)
	const socket = connect(path)
	const frames = [],
		extractor = createJsonRpcFrameExtractor()
	socket.setEncoding('utf8').on('data', (chunk) => {
		for (const frame of extractor.push(chunk)) frames.push(JSON.parse(frame))
	})
	await once(socket, 'connect')
	t.after(async () => {
		socket.destroy()
		await close(server)
		await rm(dir, { recursive: true, force: true })
	})
	return { socket, frames }
}

test('IPC live subscriptions: response precedes event; transient uninstall retires and retries exactly once', {
	timeout: 7000,
}, async (t) => {
	const calls = []
	let changed = false,
		uninstalls = 0
	const { socket, frames } = await harness(t, async (request) => {
		calls.push(request)
		if (request.method === 'eth_newBlockFilter') return 'filter1'
		if (request.method === 'eth_getFilterChanges') {
			assert.deepEqual(request.params, ['filter1'])
			if (changed) return []
			changed = true
			return ['hash1', 'hash2']
		}
		if (request.method === 'eth_getBlockByHash')
			return { hash: request.params[0], number: request.params[0] === 'hash1' ? '0x1' : '0x2' }
		if (request.method === 'eth_uninstallFilter') {
			uninstalls++
			if (uninstalls === 1) throw { code: -32042, message: 'temporary failure', data: { filter: 'filter1' } }
			return true
		}
		throw Error(`unexpected ${request.method}`)
	})
	socket.write('{"jsonrpc":"2.0","id":1,"method":"eth_subscribe","params":["newHeads"]}')
	await until(() => frames.length >= 3)
	assert.deepEqual(frames[0], { jsonrpc: '2.0', id: 1, result: '0x1' })
	assert.deepEqual(
		frames.slice(1, 3).map((frame) => frame.params),
		[
			{ subscription: '0x1', result: { hash: 'hash1', number: '0x1' } },
			{ subscription: '0x1', result: { hash: 'hash2', number: '0x2' } },
		],
	)
	socket.write('{"jsonrpc":"2.0","id":2,"method":"eth_unsubscribe","params":["0x1"]}')
	await until(() => frames.some((frame) => frame.id === 2))
	assert.deepEqual(
		frames.find((frame) => frame.id === 2),
		{ jsonrpc: '2.0', id: 2, error: { code: -32042, message: 'temporary failure', data: { filter: 'filter1' } } },
	)
	await until(() => uninstalls === 2)
	const polls = calls.filter((call) => call.method === 'eth_getFilterChanges').length
	await delay(120)
	assert.equal(uninstalls, 2)
	assert.equal(calls.filter((call) => call.method === 'eth_getFilterChanges').length, polls)
	assert.equal(frames.filter((frame) => frame.method === 'eth_subscription').length, 2)
	socket.write('{"jsonrpc":"2.0","id":3,"method":"eth_unsubscribe","params":["0x1"]}')
	await until(() => frames.some((frame) => frame.id === 3))
	assert.deepEqual(
		frames.find((frame) => frame.id === 3),
		{ jsonrpc: '2.0', id: 3, result: false },
	)
})

test('IPC live subscriptions: close during native filter installation releases late filter without activation', {
	timeout: 7000,
}, async (t) => {
	let started = false,
		release,
		uninstalls = 0
	const installed = new Promise((resolve) => {
		release = resolve
	})
	const { socket, frames } = await harness(t, async (request) => {
		if (request.method === 'eth_newFilter') {
			started = true
			return installed
		}
		if (request.method === 'eth_uninstallFilter') {
			assert.deepEqual(request.params, ['late-filter'])
			uninstalls++
			return true
		}
		throw Error(`unexpected polling after disconnect: ${request.method}`)
	})
	socket.write('{"jsonrpc":"2.0","id":1,"method":"eth_subscribe","params":["logs",{}]}')
	await until(() => started)
	const closed = once(socket, 'close')
	socket.destroy()
	await closed
	// Let the server observe the disconnect before completing the backend operation.
	await delay(25)
	release('late-filter')
	await until(() => uninstalls === 1)
	await delay(80)
	assert.deepEqual(frames, [])
	assert.equal(uninstalls, 1)
})
