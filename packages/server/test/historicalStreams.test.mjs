import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createJsonRpcFrameExtractor, extractJsonRpcFrames } from '../src/internal/extractJsonRpcFrames.js'

// Resolve the workspace dependency to its real source, without a package build or a mock.
const hooks = registerHooks({
	resolve(specifier, context, next) {
		if (specifier === '@tevm/errors')
			return {
				url: new URL('../../errors/src/ethereum/BaseError.js', import.meta.url).href,
				shortCircuit: true,
			}
		return next(specifier, context)
	},
})
const { getRequestBody } = await import('../src/internal/getRequestBody.js')
hooks.deregister()

// be047e00e441fe85ceb50a6ed6327e4d65670698: framing and stream safety fixes.
test('all 65536 UTF-16 code units match the independent ECMAScript whitespace oracle', () => {
	for (let code = 0; code <= 65535; code++) {
		const ch = String.fromCharCode(code)
		const extractor = createJsonRpcFrameExtractor()
		if (/^\s$/.test(ch)) {
			assert.deepEqual(extractor.push(`${ch}{}${ch}[]{}`), ['{}', '[]', '{}'], `space U+${code.toString(16)}`)
			assert.equal(extractor.remainingBytes(), 0)
		} else if (![123, 91].includes(code)) {
			// Nonspace, noncontainer characters begin a line, even Unicode near whitespace ranges.
			assert.deepEqual(extractor.push(ch), [])
			assert.equal(extractor.remaining(), ch)
			assert.equal(extractor.remainingBytes(), Buffer.byteLength(ch))
		}
	}
})

test('512 seeded multi-frame streams preserve escapes and UTF-8 byte counts at every split', () => {
	let seed = 0xbe047e00
	for (let n = 0; n < 512; n++) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const value = `"\\}[]{\n🧪${String.fromCharCode(0xd800 + (seed % 1024))}x${String.fromCharCode(0xdc00 + (seed % 1024))}`
		const frame = JSON.stringify({
			jsonrpc: '2.0',
			id: seed,
			method: 'eth_call',
			params: [value, { nested: [null, true] }],
		})
		const batch = `[${frame},${frame}]`
		const stream = `\ufeff${frame}\u2007${batch}\ninvalid\n{"pending":"🧪${seed}`
		const expected = [frame, batch, 'invalid']
		const suffix = `{"pending":"🧪${seed}`
		const extractor = createJsonRpcFrameExtractor()
		const frames = []
		let offset = 0
		while (offset < stream.length) {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			const width = 1 + (seed % 17)
			frames.push(...extractor.push(stream.slice(offset, offset + width)))
			assert.deepEqual(extractor.push(''), [])
			assert.equal(
				extractor.remainingBytes(),
				Buffer.byteLength(extractor.remaining()),
				`remaining bytes at case ${n}, offset ${offset}`,
			)
			offset += width
		}
		assert.deepEqual(frames, expected)
		assert.equal(extractor.remaining(), suffix)
		assert.deepEqual(extractJsonRpcFrames(stream), [expected, suffix])
		assert.notDeepEqual(
			stream.split('\n').filter(Boolean),
			expected,
			'newline-only historical framing loses concatenated boundaries',
		)
	}
})

test('body normalization uses view offsets and byte limits, and decodes every UTF-8 split', async () => {
	for (const text of ['{"result":null}', '{"value":"🧪λ"}', '\ufeff{"quantity":"0x0"}']) {
		const bytes = Buffer.from(text)
		for (let split = 0; split <= bytes.length; split++) {
			const stream = Readable.from([bytes.subarray(0, split), bytes.subarray(split)])
			assert.equal(await getRequestBody(stream, { maxBodySize: bytes.length }), text)
		}
		const backing = Buffer.concat([Buffer.from('junk'), bytes, Buffer.from('suffix')])
		for (const body of [
			backing.subarray(4, 4 + bytes.length),
			new DataView(backing.buffer, backing.byteOffset + 4, bytes.length),
		]) {
			assert.equal(await getRequestBody({ body }, { maxBodySize: bytes.length }), text)
			const oversized = await getRequestBody({ body }, { maxBodySize: bytes.length - 1 })
			assert.equal(oversized.kind, 'oversized')
			assert.equal(oversized.name, 'ReadRequestBodyError')
		}
	}
	// Decoded streams can split a surrogate pair; exact limit is four UTF-8 bytes.
	assert.equal(
		await getRequestBody(Readable.from(['\ud83e', '', '\uddea']), {
			maxBodySize: 4,
		}),
		'🧪',
	)
	const cycle = {}
	cycle.self = cycle
	for (const body of [cycle, { amount: 1n }, Symbol('invalid')]) {
		const result = await getRequestBody({ body })
		assert.equal(result.kind, 'invalid')
		assert.doesNotThrow(() => JSON.stringify(result))
	}
})

test('real HTTP incoming messages preserve fragmented UTF-8 bodies and reject one-byte overflow', async () => {
	const text = JSON.stringify({
		jsonrpc: '2.0',
		id: 7,
		method: 'eth_call',
		params: ['🧪'],
	})
	const bytes = Buffer.from(text)
	const server = createServer(async (req, res) => {
		const result = await getRequestBody(req, { maxBodySize: bytes.length })
		res.writeHead(typeof result === 'string' ? 200 : 413, {
			'content-type': 'application/json',
			connection: 'close',
		})
		res.end(JSON.stringify(typeof result === 'string' ? { body: result } : { kind: result.kind }))
	})
	try {
		// Use local IPC for HTTP so the factory sandbox can keep network access disabled.
		const socketPath = process.platform === 'win32' ? `\\\\.\\pipe\\tevm-${randomUUID()}` : join(tmpdir(), randomUUID())
		server.listen(socketPath)
		await once(server, 'listening')
		const send = (payload) =>
			new Promise((resolve, reject) => {
				const req = request(
					{
						socketPath,
						method: 'POST',
						agent: false,
					},
					(res) => {
						let body = ''
						res.setEncoding('utf8')
						res.on('data', (chunk) => {
							body += chunk
						})
						res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }))
					},
				)
				req.on('error', reject)
				for (let i = 0; i < payload.length; i++) req.write(payload.subarray(i, i + 1))
				req.end()
			})
		assert.deepEqual(await send(bytes), { status: 200, body: { body: text } })
		assert.deepEqual(await send(Buffer.concat([bytes, Buffer.from(' ')])), {
			status: 413,
			body: { kind: 'oversized' },
		})
	} finally {
		server.closeAllConnections()
		if (server.listening)
			await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
	}
})

test('one-megabyte fragmented frame has exact incremental byte accounting', {
	timeout: 10000,
}, () => {
	const frame = JSON.stringify({ params: ['🧪'.repeat(250000)] })
	const extractor = createJsonRpcFrameExtractor()
	const frames = []
	let pending = 0
	for (let i = 0; i < frame.length; i += 127) {
		const chunk = frame.slice(i, i + 127)
		frames.push(...extractor.push(chunk))
		pending += chunk.length
		if (pending < frame.length && i % (127 * 1024) === 0)
			assert.equal(extractor.remainingBytes(), Buffer.byteLength(frame.slice(0, pending)))
	}
	assert.deepEqual(frames, [frame])
	assert.equal(extractor.remainingBytes(), 0)
})
