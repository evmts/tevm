import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import '../../server/test/runtimeSupport.mjs'
import { restoreInvalidRequests } from '../src/createNativeBackend.js'
import { guardNulBytes } from '../src/guardNulBytes.js'

const { parseRpcResponse } = await import('../src/parseRpcResponse.js')

// Bounded stress gates catch hangs/pathological growth. Timings are evidence, not baseline regressions.
test('runtime stress: large guard inputs, parser throughput and 10000-item repair retain exact results', {
	timeout: 15000,
}, (t) => {
	const timings = {}
	let calls = 0
	const guard = guardNulBytes((wire) => {
		calls++
		return wire.length
	})
	const large = 'a'.repeat(1024 * 1024)
	let start = performance.now()
	for (let i = 0; i < 128; i++) {
		assert.equal(guard(large), large.length)
		assert.equal(JSON.parse(guard(`${large}\0`)).error.code, -32700)
	}
	timings.guard128MiB = performance.now() - start
	assert.equal(calls, 128)
	start = performance.now()
	const wire = '{"jsonrpc":"2.0","id":1,"result":{"bytes":"0x00","nullable":null,"list":[1,2,3]}}'
	let checksum = 0
	for (let i = 0; i < 100000; i++) checksum += parseRpcResponse(wire, 1).list[2]
	assert.equal(checksum, 300000)
	timings.parse100k = performance.now() - start
	start = performance.now()
	const batch = JSON.stringify([{ id: 1 }, ...Array(10000).fill({})])
	const native = '[{"jsonrpc":"2.0","id":9007199254740993,"result":9007199254740993}]'
	const fixed = restoreInvalidRequests(batch, native)
	const parsed = JSON.parse(fixed)
	assert.equal(parsed.length, 10001)
	assert.ok(fixed.startsWith(native.slice(0, -1)))
	assert.equal(
		parsed.slice(1).every((value) => value.error.code === -32600 && value.id === null),
		true,
	)
	assert.equal(restoreInvalidRequests(batch, fixed), fixed)
	timings.repair10k = performance.now() - start
	t.diagnostic(JSON.stringify({ unit: 'ms', ...timings }))
})
