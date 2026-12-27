import { describe, expect, expectTypeOf, it } from 'vitest'
import { BaseError } from './BaseError.js'

describe('BaseError (additional cases)', () => {
	class CustomError extends BaseError {
		constructor(message: string, args: any) {
			super(message, args, 'CustomError')
		}
	}

	// Create a custom error with errorType for testing
	// This class is part of the test suite setup, even if not directly used in this file
	class CustomErrorWithType extends Error {
		errorType = 'CustomTypeError'
	}

	it('preserves the complete docs link across nested wrappers', () => {
		const cause = new CustomError('inner', {
			docsBaseUrl: 'https://docs.example.test',
			docsPath: '/guide',
			docsSlug: 'fix',
		})
		const middle = new CustomError('middle', { cause, docsPath: '/middle' })
		const outer = new CustomError('outer', { cause: middle, docsPath: '/outer' })
		expect(outer.docsPath).toBe('/guide')
		expect(outer.message.split('\n')).toContain('Docs: https://docs.example.test/guide#fix')
	})

	it('uses the base and slug of the error providing the docs path', () => {
		const docs = { docsBaseUrl: 'https://docs.example.test', docsPath: '/guide', docsSlug: 'fix' }
		const cause = new CustomError('inner', { docsPath: '/inner' })
		const wrapper = new CustomError('outer', { ...docs, cause })
		expect(wrapper.message.split('\n')).toContain('Docs: https://tevm.sh/inner')
		const fallback = new CustomError('outer', { ...docs, cause: new CustomError('inner', {}) })
		expect(fallback.message.split('\n')).toContain('Docs: https://docs.example.test/guide#fix')
	})

	it('keeps bigint values in plain object details without mutating the cause', () => {
		const cause = { gas: 1n, nested: { values: [2n] } }
		const error = new CustomError('failed', { cause })
		const details = '{"gas":"1","nested":{"values":["2"]}}'
		expect(error.details).toBe(details)
		expect(error.message).toContain(`Details: ${details}`)
		expect(error.cause).toBe(cause)
		expect(cause.gas).toBe(1n)
	})

	it('keeps standard JSON encodings for existing diagnostic fields', () => {
		const date = new Date(0)
		const shared = { date, bytes: Buffer.from([1]), boxed: Object(123), optional: undefined }
		const error = new CustomError('bad', { cause: { first: shared, again: shared } })
		expectTypeOf(error.toJSON()).toEqualTypeOf<Record<string, unknown>>()
		expect(JSON.parse(JSON.stringify(error)).cause).toEqual(JSON.parse(JSON.stringify(error.cause)))
	})

	it('serializes nested bigints and cycles without changing the cause', () => {
		const cause: unknown[] = [0n, Object(1n)]
		cause.push(cause)
		const error = new CustomError('bad', { cause })
		expect(JSON.parse(JSON.stringify(error)).cause).toEqual(['0', '1', '[Circular]'])
		expect(error.cause).toBe(cause)
	})

	it('should handle null cause', () => {
		const error = new CustomError('Error with null cause', {
			cause: null,
		})
		expect(error.message).not.toContain('Details:')
	})

	it('should handle undefined cause', () => {
		const error = new CustomError('Error with undefined cause', {
			cause: undefined,
		})
		expect(error.message).not.toContain('Details:')
	})

	it('should handle primitive non-object cause', () => {
		const error = new CustomError('Error with number cause', {
			cause: 42,
		})
		expect(error.message).toContain('Details:')
	})

	// The error's errorType is only used when the cause is an Error object
	// Let's test with both approaches
	it('should handle plain object with errorType property', () => {
		// Create a plain object that will get JSON.stringified
		const mockError = {
			errorType: 'CustomTypeError',
		}
		const error = new CustomError('Error with errorType object', {
			cause: mockError,
		})
		// For plain objects, the entire object is stringified
		expect(error.message).toContain('Details: {"errorType":"CustomTypeError"}')
	})

	// Let's skip this test for now since it's difficult to test this edge case directly
	// The branch coverage for the lines 67-71 in BaseError.js is lower priority
	it('should handle Error instance gracefully', () => {
		const mockErrorInstance = new Error('Regular error')
		const error = new CustomError('Error wrapper', {
			cause: mockErrorInstance,
		})
		expect(error.message).toContain('Details: Regular error')
	})

	it('should handle Error instance with errorType property', () => {
		const mockErrorWithType = new CustomErrorWithType('Error with type')
		const error = new CustomError('Error wrapper', {
			cause: mockErrorWithType,
		})

		expect(error.message).toContain('Details: Error with type')

		// When an Error has an empty message, fall back to its errorType diagnostic field.
		const emptyMessageError = new CustomErrorWithType('')
		const fallbackError = new CustomError('Error wrapper', {
			cause: emptyMessageError,
		})
		expect(fallbackError.details).toBe('CustomTypeError')
		expect(fallbackError.message).toContain('Details: CustomTypeError')
	})

	it('should handle error with cause that cannot be stringified', () => {
		// Create a circular reference that can't be JSON stringified
		const circular: any = {}
		circular.self = circular

		const error = new CustomError('Error with circular reference cause', {
			cause: circular,
		})
		expect(error.message).toContain('Details: Unable to parse error details')
	})

	it('should return null when walking with predicate and no match found', () => {
		const error = new CustomError('Test error', {})
		const result = error.walk((err: Error) => err instanceof Date)
		expect(result).toBeNull()
	})

	it('should handle walk with no predicate', () => {
		const error = new CustomError('Test error', {})
		const result = error.walk()
		expect(result).toBe(error)
	})

	it('should handle deeply nested causes', () => {
		const deepest = new Error('Deepest cause')
		const middle = new CustomError('Middle cause', { cause: deepest })
		const top = new CustomError('Top error', { cause: middle })

		// Find the deepest Error (not BaseError)
		const result = top.walk((err: Error) => !(err instanceof BaseError) && err instanceof Error)

		expect(result).toBe(deepest)
	})
})

it('walks a deep cause chain and visits each object in a cycle once', () => {
	class TestError extends BaseError {
		constructor() {
			super('outer', undefined, 'TestError')
		}
	}
	const error = new TestError()
	const cause = new TypeError('inner', { cause: new Error('nested') })
	error.cause = cause
	expect(JSON.parse(JSON.stringify(error)).cause).toEqual({
		name: 'TypeError',
		message: 'inner',
		cause: { name: 'Error', message: 'nested' },
	})
	for (const cycle of [error, cause]) {
		cycle.cause = error
		const visited: unknown[] = []
		expect(
			error.walk((current: unknown) => {
				visited.push(current)
				return false
			}),
		).toBeNull()
		expect(visited).toEqual(cycle === error ? [error] : [error, cause])
		expect(error.walk()).toBe(error)
		error.cause = cause
	}
	let deep: Error = new Error()
	const leaf = deep
	for (let i = 0; i < 15000; i++) deep = new Error('', { cause: deep })
	error.cause = deep
	expect(error.walk()).toBe(leaf)
})
