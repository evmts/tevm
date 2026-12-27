import assert from 'node:assert/strict'
import test from 'node:test'
import { InvalidBytesSizeError } from '../src/data/InvalidByteSizeError.js'
import { DefensiveNullCheckError } from '../src/defensive/DefensiveNullCheckError.js'
import { UnreachableCodeError } from '../src/defensive/UnreachableCodeError.js'
import { InternalError } from '../src/ethereum/InternalErrorError.js'
import { InvalidParamsError } from '../src/ethereum/InvalidParamsError.js'
import { RevertError } from '../src/ethereum/RevertError.js'
import { ForkError } from '../src/fork/ForkError.js'

// Extends 421f2f11fac2cdd4adc7928b71af32d636ee2482 and
// 6006ae8fddabe9bf2c0565f86ef3d01d880fc4bd into object graphs and subclass boundaries.
const wire = (value) => JSON.parse(JSON.stringify(value))

test('512 generated shared/cyclic diagnostics distinguish ancestors from shared siblings', () => {
	let seed = 0x421f2f11
	for (let i = 0; i < 512; i++) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
		const amount = 2n ** BigInt(seed % 257) * (i % 2 ? -1n : 1n)
		const root = { balance: amount }
		const shared = { owner: root, amount }
		root.a = shared
		root.b = shared
		root.items = [shared, root, null]
		const error = new InternalError('state failed', { cause: root })
		const expectedShared = { owner: '[Circular]', amount: amount.toString() }
		const expected = {
			balance: amount.toString(),
			a: expectedShared,
			b: expectedShared,
			items: [expectedShared, '[Circular]', null],
		}
		assert.deepEqual(wire(error).cause, expected)
		assert.deepEqual(wire(error).cause, expected, 'snapshot must not retain traversal state between calls')
		assert.equal(error.cause, root)
		assert.equal(root.a, root.b)
		assert.equal(root.balance, amount)
		assert.throws(() => JSON.stringify(root), TypeError, 'historical plain-JSON behavior must be rejected')
	}
})

test('documentation provenance and native fallback survive six concrete subclass constructors', () => {
	const constructors = [
		(m, a) => new InternalError(m, a),
		(m, a) => new InvalidParamsError(m, a),
		(m, a) => new RevertError(m, { ...a, raw: '0xdeadbeef' }),
		(m, a) => new ForkError(m, a),
		(m, a) => new DefensiveNullCheckError(m, a),
		(m, a) => new InvalidBytesSizeError(31, 32, m, a),
	]
	for (const make of constructors) {
		const cause = Object.assign(new Error(''), { errorType: 'NativeFailure' })
		const origin = make('origin', {
			cause,
			docsBaseUrl: 'https://diagnostics.example',
			docsPath: '/origin',
			docsSlug: 'native',
		})
		assert.equal(origin.details, 'NativeFailure')
		const wrapped = make('wrapper', {
			cause: origin,
			docsBaseUrl: 'https://wrong.invalid',
			docsPath: '/wrong',
			docsSlug: 'wrong',
		})
		assert.match(wrapped.message, /Docs: https:\/\/diagnostics\.example\/origin#native/)
		assert.equal(wrapped.details, 'NativeFailure')
		assert.equal(wrapped.walk(), cause)
		assert.equal(
			wrapped.walk((x) => x === origin),
			origin,
		)
		assert.equal(make('override', { cause, details: '' }).details, undefined)
		assert.equal(make('override', { cause, details: 'explicit' }).details, 'explicit')
		assert.equal(wire(wrapped).cause.cause.errorType, 'NativeFailure')
	}
})

test('AggregateError, custom toJSON, boxed bigint, dates and native nonenumerable causes retain their wire semantics', () => {
	const calls = []
	const custom = {
		toJSON(key) {
			calls.push(key)
			return { height: 42n }
		},
	}
	const native = new AggregateError([new TypeError('bad input', { cause: { gas: 21n } }), custom], 'provider failed', {
		cause: { retry: 2n },
	})
	const error = new InternalError('wrapped', {
		cause: native,
		meta: {
			time: new Date('2026-01-01T00:00:00Z'),
			boxed: Object(7n),
			a: custom,
		},
	})
	// Construction can consult custom.toJSON while deriving details; count snapshot calls separately.
	calls.length = 0
	const result = wire(error)
	assert.deepEqual(result.cause, {
		name: 'AggregateError',
		message: 'provider failed',
		cause: { retry: '2' },
		errors: [{ name: 'TypeError', message: 'bad input', cause: { gas: '21' } }, { height: '42' }],
	})
	assert.deepEqual(result.meta, {
		time: '2026-01-01T00:00:00.000Z',
		boxed: '7',
		a: { height: '42' },
	})
	assert.deepEqual(calls.sort(), ['1', 'a'])
	assert.equal(native.errors[1], custom)
	assert.equal(native.cause.retry, 2n)
})

test('cause walking is bounded by unique nodes, including self cycles and late cycle entries', {
	timeout: 10000,
}, () => {
	for (const [length, entry] of [
		[1, 0],
		[2, 1],
		[257, 13],
		[20000, 19999],
		[20000, 0],
	]) {
		const nodes = Array.from({ length }, (_, index) => ({ index }))
		for (let i = 0; i < length - 1; i++) nodes[i].cause = nodes[i + 1]
		nodes.at(-1).cause = nodes[entry]
		const error = new InternalError('cycle', { cause: nodes[0] })
		let visits = 0
		assert.equal(
			error.walk(() => {
				visits++
				return false
			}),
			null,
		)
		assert.equal(visits, length + 1, 'each unique cause and the wrapper are tested exactly once')
		assert.equal(error.walk(), nodes[entry])
		assert.equal(
			error.walk((x) => x === nodes.at(-1)),
			nodes.at(-1),
		)
	}
})

// UnreachableCodeError deliberately supplies its own default details.
test('unreachable values retain signed bigint diagnostics and explicit detail precedence', () => {
	for (const value of [0n, 2n ** 256n - 1n, -(2n ** 256n)]) {
		const error = new UnreachableCodeError(value)
		assert.equal(error.details, `Unreachable value: "${value}"`)
		assert.equal(wire(error).value, value.toString())
		assert.equal(error.value, value)
		assert.equal(new UnreachableCodeError(value, 'override', { details: '' }).details, undefined)
	}
})
