import assert from 'node:assert/strict'
import test from 'node:test'
import '../../server/test/runtimeSupport.mjs'
import { createNativeBackend, restoreInvalidRequests } from '../src/createNativeBackend.js'
import { guardNulBytes } from '../src/guardNulBytes.js'

const { parseRpcResponse } = await import('../src/parseRpcResponse.js')
const { NativeRpcError } = await import('../src/NativeRpcError.js')
const parseError = '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}'
const invalid = '{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}'

test('NUL: every insertion position rejects before boundary; escaped control data passes verbatim', async () => {
	const inputs = [
		'{"jsonrpc":"2.0","id":9007199254740993,"method":"eth_chainId"}',
		'[{"jsonrpc":"2.0","id":1,"method":"eth_call","params":["Ω😀"]},{"method":"notify"}]',
		'{"jsonrpc":"2.0","method":"notify"}',
	]
	for (const input of inputs) {
		const calls = []
		const sentinel = Promise.resolve('exact backend response')
		const guarded = guardNulBytes((wire) => {
			calls.push(wire)
			return sentinel
		})
		for (let position = 0; position <= input.length; position++) {
			assert.equal(await guarded(`${input.slice(0, position)}\0${input.slice(position)}`), parseError)
		}
		for (const value of [undefined, null, 1, {}, [], Buffer.from(input)]) assert.equal(await guarded(value), parseError)
		assert.deepEqual(calls, [])
		assert.equal(guarded(input), sentinel)
		for (let control = 0; control < 32; control++) {
			const escaped = JSON.stringify({ id: 1, method: 'echo', params: [String.fromCharCode(control)] })
			assert.equal(guarded(escaped), sentinel)
			assert.equal(calls.at(-1), escaped)
		}
		// C-string truncation would accept this complete prefix; the guard must reject it.
		assert.doesNotThrow(() => JSON.parse(`${input}\0ignored`.split('\0')[0]))
	}
})

test('response parser: 1024 generated results/errors preserve code, message and nested data', () => {
	const values = [null, false, 0, '', '0x0', '0x00', [], {}, { nested: [null, 'Ω😀', { raw: '0x00' }] }]
	for (let i = 0; i < 1024; i++) {
		const value = values[i % values.length]
		const result = JSON.stringify({ jsonrpc: '2.0', id: i, result: value })
		assert.deepEqual(parseRpcResponse(result, i), value)
		const error = { code: -32768 + i, message: i % 2 ? '' : `native Ω ${i}`, ...(i % 3 ? { data: value } : {}) }
		const wire = JSON.stringify({ jsonrpc: '2.0', id: i % 2 ? null : i, error })
		assert.throws(
			() => parseRpcResponse(wire, i),
			(actual) => {
				assert.ok(actual instanceof NativeRpcError)
				assert.equal(actual.code, error.code)
				assert.equal(actual.shortMessage, error.message)
				assert.deepEqual(actual.data, error.data)
				assert.equal(Object.hasOwn(actual, 'data'), Object.hasOwn(error, 'data'))
				return true
			},
		)
	}
})

test('response parser: malformed envelopes cannot masquerade as successful undefined', () => {
	const valid = { jsonrpc: '2.0', id: 1, result: null }
	const malformed = [
		null,
		'not JSON',
		'null',
		'[]',
		'1',
		'{}',
		JSON.stringify({ ...valid, id: '1' }),
		JSON.stringify({ ...valid, id: null }),
		JSON.stringify({ ...valid, jsonrpc: '1.0' }),
	]
	for (const error of [
		null,
		[],
		'bad',
		{},
		{ code: 0.5, message: 'bad' },
		{ code: '-32000', message: 'bad' },
		{ code: -32000, message: null },
	]) {
		malformed.push(JSON.stringify({ jsonrpc: '2.0', id: 1, error }))
		malformed.push(JSON.stringify({ ...valid, error }))
	}
	malformed.push(JSON.stringify({ jsonrpc: '2.0', id: 1 }))
	for (const wire of malformed)
		assert.throws(
			() => parseRpcResponse(wire, 1),
			(error) => !(error instanceof NativeRpcError),
		)
})

test('invalid-envelope repair: generated mixed batches restore only missing errors, never reencode native integers', () => {
	const nativeEntry = '{"jsonrpc":"2.0","id":9007199254740993,"result":9007199254740993}'
	for (let missing = 1; missing <= 96; missing++) {
		const input = JSON.stringify([
			...Array.from({ length: missing }, (_, i) => (i % 2 ? { jsonrpc: '1.0', method: 'invalid' } : {})),
			{ jsonrpc: '2.0', method: 'notification' },
			{ jsonrpc: '2.0', id: 1, method: 'eth_chainId' },
		])
		for (let present = 0; present <= missing; present++) {
			const initial = `[${[nativeEntry, ...Array(present).fill(invalid)].join(',')}]`
			const expected = `[${[nativeEntry, ...Array(missing).fill(invalid)].join(',')}]`
			assert.equal(restoreInvalidRequests(input, initial), expected)
			assert.equal(restoreInvalidRequests(input, expected), expected)
			assert.notEqual(JSON.stringify(JSON.parse(expected)), expected)
		}
	}
	assert.equal(restoreInvalidRequests('{}', null), invalid)
	assert.equal(restoreInvalidRequests('{"jsonrpc":"2.0","method":"notify"}', null), null)
	assert.equal(restoreInvalidRequests('[{},{}]', null), `[${invalid},${invalid}]`)
	assert.equal(restoreInvalidRequests('garbage', parseError), parseError)
})

test('native adapter: synchronous and async ordinary errors preserve identity without replay', async () => {
	for (const asynchronous of [false, true]) {
		const failure = new Error('disk write failed after state mutation')
		let writes = 0
		let syncCalls = 0
		class Boundary {
			constructor() {
				if (asynchronous)
					this.rpcAsync = async () => {
						writes++
						throw failure
					}
			}
			rpc() {
				syncCalls++
				writes++
				throw failure
			}
			close() {}
		}
		const backend = createNativeBackend(Boundary, {})
		await assert.rejects(
			async () => backend.rpc('{"id":1,"method":"mutate"}'),
			(error) => error === failure,
		)
		assert.equal(writes, 1)
		assert.equal(syncCalls, asynchronous ? 0 : 1)
	}
})

test('native adapter: legacy async capability failure falls back once then stays synchronous', async () => {
	for (const rejection of [false, true]) {
		let asynchronous = 0
		let synchronous = 0
		class Boundary {
			rpcAsync() {
				asynchronous++
				const error = new Error('binary does not support rpcAsync')
				if (rejection) return Promise.reject(error)
				throw error
			}
			rpc() {
				synchronous++
				return '{"jsonrpc":"2.0","id":1,"result":"0x00"}'
			}
			close() {}
		}
		const backend = createNativeBackend(Boundary, {})
		for (let i = 0; i < 256; i++)
			assert.equal(await backend.rpc('{"id":1}'), '{"jsonrpc":"2.0","id":1,"result":"0x00"}')
		assert.equal(asynchronous, 1)
		assert.equal(synchronous, 256)
	}
})

test('native startup: full-client IO errors retain exact original identity without compatibility probe', () => {
	const messages = [
		'ENOENT: missing file',
		'EACCES',
		'EPERM',
		'EEXIST',
		'ENOTDIR',
		'EISDIR',
		'database lock held',
		'Permission denied',
		'directory unavailable',
		'genesis invalid',
		'era1 corrupt',
		'file missing',
		'path invalid',
		'open failed',
		'read failed',
		'write failed',
		'disk full',
		'storage unavailable',
	]
	const fields = [
		'datadir',
		'storage_engine',
		'cache_mb',
		'history_retention',
		'era1_dir',
		'genesis_alloc_path',
		'allow_engine_methods',
	]
	for (const field of fields)
		for (const message of messages) {
			const failure = Object.assign(new Error(message), { code: 'ORIGINAL', extra: { path: '/test-only' } })
			let constructed = 0
			class Boundary {
				constructor() {
					constructed++
					throw failure
				}
			}
			assert.throws(
				() => createNativeBackend(Boundary, { [field]: 'test' }),
				(error) => error === failure,
			)
			assert.equal(constructed, 1)
		}
})

test('native startup: compatibility probe cleanup cannot replace original failure; invalid options do not probe', () => {
	const original = new Error('unsupported option')
	let closed = 0
	class Legacy {
		constructor(config) {
			if ('datadir' in config) throw original
		}
		close() {
			closed++
			throw new Error('cleanup failed')
		}
	}
	assert.throws(
		() => createNativeBackend(Legacy, { datadir: '/test-only' }),
		(error) => {
			assert.equal(error.cause, original)
			assert.match(error.message, /Upgrade/)
			return true
		},
	)
	assert.equal(closed, 1)
	for (const config of [{ hardfork: 'invented' }, { enable_eip8141: 'yes' }, { enable_pq_precompiles: 1 }]) {
		let attempts = 0
		class Invalid {
			constructor() {
				attempts++
				throw original
			}
		}
		assert.throws(
			() => createNativeBackend(Invalid, config),
			(error) => error === original,
		)
		assert.equal(attempts, 1)
	}
})
