import { describe, expect, it } from 'vitest'
import { ReadRequestBodyError } from './ReadRequestBodyError.js'

describe('ReadRequestBodyError', () => {
	it('should create an error with the correct properties', () => {
		const error = new ReadRequestBodyError('Test error message', {
			cause: new Error('Test details'),
		})

		expect(error.message).toContain('Test error message')
		expect(error.cause).toBeInstanceOf(Error)
		expect((error.cause as Error).message).toBe('Test details')
		expect(error.name).toBe('ReadRequestBodyError')
		expect(error._tag).toBe('ReadRequestBodyError')
		expect(error.docsPath).toBe('/reference/tevm/errors/classes/readrequestbodyerror/')
	})

	it('should create an error without optional parameters', () => {
		const error = new ReadRequestBodyError('Test error message')

		expect(error.kind).toBe('read_error')
		expect(error.message).toContain('Test error message')
		expect(error.name).toBe('ReadRequestBodyError')
		expect(error._tag).toBe('ReadRequestBodyError')
		expect(error.docsPath).toBe('/reference/tevm/errors/classes/readrequestbodyerror/')
	})
})

it('should preserve explicit request body failure kinds', () => {
	const oversized = new ReadRequestBodyError('Request body too large', { kind: 'oversized' })
	const invalid = new ReadRequestBodyError('Invalid request body', { kind: 'invalid' })

	expect(oversized.kind).toBe('oversized')
	expect(invalid.kind).toBe('invalid')
})
