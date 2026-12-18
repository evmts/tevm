import { describe, expect, it } from 'vitest'
import * as errors from './index.js'

describe('@tevm/errors serialization, walk, and diagnostic contracts', () => {
	describe('BaseError.walk()', () => {
		it('walks deep cause chains to the root error when no predicate is supplied', () => {
			const root = new Error('root failure')
			const middle = new errors.ExecutionError('middle layer', { cause: root })
			const top = new errors.InternalError('top layer', { cause: middle })

			expect(top.walk()).toBe(root)
			expect(top.walk((e: unknown) => e instanceof errors.ExecutionError)).toBe(middle)
			expect(top.walk((e: unknown) => e === top)).toBe(top)
			expect(top.walk(() => false)).toBeNull()
		})

		it('terminates on cyclic cause chains and handles non-Error causes safely', () => {
			const first = new errors.InternalError('cycle a')
			const second = new errors.InternalError('cycle b', { cause: first })
			Object.defineProperty(first, 'cause', { value: second, configurable: true })

			expect(() => first.walk()).not.toThrow()
			expect(first.walk((e: unknown) => e === second)).toBe(second)
			expect(first.walk(() => false)).toBeNull()

			const withStringCause = new errors.InternalError('primitive cause', {
				cause: 'raw-string-cause' as unknown as Error,
			})
			expect(withStringCause.walk()).toBe('raw-string-cause')
		})

		it('does not return undefined when an error has an own undefined cause property', () => {
			const leaf = new errors.InvalidParamsError('bad input')
			Object.defineProperty(leaf, 'cause', { value: undefined, configurable: true })
			expect(leaf.walk()).toBe(leaf)
		})
	})

	describe('BaseError.toJSON()', () => {
		it('serializes core fields, nested BaseError causes, and AggregateError sub-errors', () => {
			const subA = new errors.InvalidAddressError('bad recipient', { meta: { index: 0 } })
			const subB = new RangeError('gas out of range')
			const agg = new AggregateError([subA, subB], 'batch validation failed')
			const outer = new errors.InvalidTransactionError('tx batch rejected', {
				cause: agg,
				meta: { count: 2, label: 'batch-1' },
				metaMessages: ['Hint: inspect each inner error'],
				docsBaseUrl: 'https://docs.example.test',
				docsPath: '/tx/batch',
			})

			const raw = JSON.parse(JSON.stringify(outer)) as Record<string, unknown>
			expect(raw['name']).toBe('InvalidTransaction')
			expect(raw['_tag']).toBe('InvalidTransaction')
			expect(raw['shortMessage']).toBe('tx batch rejected')
			expect(raw['docsPath']).toBe('/tx/batch')
			expect(raw['metaMessages']).toEqual(['Hint: inspect each inner error'])
			expect(raw['meta']).toEqual({ count: 2, label: 'batch-1' })

			const cause = raw['cause'] as {
				name: string
				message: string
				errors: Array<Record<string, unknown>>
			}
			expect(cause.name).toBe('AggregateError')
			expect(cause.message).toBe('batch validation failed')
			expect(cause.errors).toHaveLength(2)
			expect(cause.errors[0]?.['name']).toBe('InvalidAddress')
			expect(cause.errors[1]?.['name']).toBe('RangeError')
			expect(cause.errors[1]?.['message']).toBe('gas out of range')
		})

		it('handles circular references inside error causes without throwing during JSON.stringify', () => {
			const errA = new errors.InternalError('circular A')
			const errB = new errors.InternalError('circular B', { cause: errA })
			Object.defineProperty(errA, 'cause', { value: errB, configurable: true })

			const json = JSON.stringify(errA)
			expect(json).toContain('circular A')
			expect(json).toContain('circular B')
		})
	})

	describe('ForkError edge cases', () => {
		it('normalizes string, number, NaN, and missing codes on causes', () => {
			const floatCode = new errors.ForkError('float code', {
				cause: { code: 3.14, message: 'non-integer' } as unknown as Error,
			})
			expect(floatCode.code).toBe(errors.ResourceNotFoundError.code)

			const nanCode = new errors.ForkError('nan code', {
				cause: { code: Number.NaN, message: 'nan' } as unknown as Error,
			})
			expect(nanCode.code).toBe(errors.ResourceNotFoundError.code)

			const blankStringCode = new errors.ForkError('blank string code', {
				cause: { code: '   ', message: 'blank' } as unknown as Error,
			})
			expect(blankStringCode.code).toBe(errors.ResourceNotFoundError.code)

			const validStringCode = new errors.ForkError('valid string code', {
				cause: { code: ' -32001 ', message: 'missing block' } as unknown as Error,
			})
			expect(validStringCode.code).toBe(-32001)

			const nullCause = new errors.ForkError('null cause', { cause: null as unknown as Error })
			expect(nullCause.code).toBe(errors.ResourceNotFoundError.code)
			expect(nullCause.message).toContain('null cause')
		})

		it('respects custom docsBaseUrl and docsPath overrides on ForkError', () => {
			const err = new errors.ForkError('fork down', {
				cause: { code: -32002, message: 'unavailable' },
				docsBaseUrl: 'https://fork.example.test',
				docsPath: '/fork-guide',
				meta: { endpoint: 'rpc-1' },
			})
			expect(err.docsPath).toBe('/fork-guide')
			expect(err.message).toContain('Docs: https://fork.example.test/fork-guide')
			expect(err.meta).toEqual({ endpoint: 'rpc-1' })
		})
	})

	describe('AccountLockedError, RevertError, and InvalidBytesSizeError specifics', () => {
		it('uses EIP-1474 code -32020 on AccountLockedError and code 3 on RevertError', () => {
			expect(errors.AccountLockedError.code).toBe(-32020)
			const locked = new errors.AccountLockedError('account locked', { meta: { account: '0x1' } })
			expect(locked.code).toBe(-32020)
			expect(locked.meta).toEqual({ account: '0x1' })

			expect(errors.RevertError.code).toBe(3)
			const revert = new errors.RevertError('reverted', {
				raw: '0x08c379a0',
				docsBaseUrl: 'https://custom.tevm.sh',
				docsPath: '/revert',
			})
			expect(revert.code).toBe(3)
			expect(revert.raw).toBe('0x08c379a0')
			expect(revert.message).toContain('Docs: https://custom.tevm.sh/revert')
		})

		it('supports custom docs and meta on InvalidBytesSizeError', () => {
			const err = new errors.InvalidBytesSizeError(4, 32, 'bad selector length', {
				docsBaseUrl: 'https://custom.tevm.sh',
				docsPath: '/bytes-size',
				meta: { field: 'slot' },
			})
			expect(err.size).toBe(4)
			expect(err.expectedSize).toBe(32)
			expect(err.docsPath).toBe('/bytes-size')
			expect(err.message).toContain('Docs: https://custom.tevm.sh/bytes-size')
			expect(err.meta).toEqual({ field: 'slot' })
		})
	})
})
