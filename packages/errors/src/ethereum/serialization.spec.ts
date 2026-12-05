import { expect, it } from 'vitest'
import { ForkError, InternalError, InvalidParamsError, RevertError } from '../index.js'

function json(error: Error): Record<string, unknown> {
	return JSON.parse(JSON.stringify(error))
}

it('passes the containing property key to diagnostic toJSON methods', () => {
	const fields = [
		{
			toJSON(key: string) {
				return { key, quantity: 2n ** 64n }
			},
		},
	]
	const error = new InternalError('native details', { cause: { fields } })
	expect(json(error)['cause']).toEqual({
		fields: [{ key: '0', quantity: '18446744073709551616' }],
	})
	expect(error.cause).toEqual({ fields })
})

it('keeps nonenumerable native Error causes and their diagnostic data', () => {
	const inner = new Error('transport disconnected', { cause: { retryAfter: 5n } })
	const outer = new TypeError('provider failed', { cause: inner })
	const error = new ForkError('fork request failed', { cause: outer })
	expect(json(error)['cause']).toEqual({
		name: 'TypeError',
		message: 'provider failed',
		cause: { name: 'Error', message: 'transport disconnected', cause: { retryAfter: '5' } },
	})
	expect(error.walk()).toEqual({ retryAfter: 5n })
	expect(error.walk((cause: unknown) => cause instanceof TypeError)).toBe(outer)
	expect(error.cause).toBe(outer)
})

it('preserves repeated subtrees while replacing back references in each traversal', () => {
	const shared: Record<string, unknown> = { height: 2n }
	const payload = { first: shared, second: shared }
	shared['parent'] = payload
	const error = new InternalError('state traversal failed', { cause: payload })
	expect(json(error)['cause']).toEqual({
		first: { height: '2', parent: '[Circular]' },
		second: { height: '2', parent: '[Circular]' },
	})
	expect(shared['parent']).toBe(payload)
})

it('recovers the first repeated Error when walking a cause cycle', () => {
	const inner = new Error('inner')
	const outer = new InternalError('outer', { cause: inner })
	Object.defineProperty(inner, 'cause', { value: outer })
	expect(outer.walk()).toBe(outer)
	expect(outer.walk((cause: unknown) => cause === inner)).toBe(inner)
	expect(outer.walk((cause: unknown) => typeof cause === 'string')).toBeNull()
	expect(json(outer)['cause']).toEqual({ name: 'Error', message: 'inner', cause: '[Circular]' })
})

it('preserves a null upstream JSON-RPC result and canonical quantities in the diagnostic payload', () => {
	const upstream = {
		jsonrpc: '2.0',
		id: 7,
		error: { code: -32602, message: 'invalid block', data: { blockNumber: '0x0', result: null } },
	}
	const error = new InternalError('provider rejected request', { cause: upstream.error })
	expect(json(error)['cause']).toEqual({
		code: -32602,
		message: 'invalid block',
		data: { blockNumber: '0x0', result: null },
	})
	expect(error.cause).toBe(upstream.error)
	expect(upstream.error.code).toBe(InvalidParamsError.code)
})

it('keeps empty revert data distinct from an absent raw field', () => {
	const empty = new RevertError('execution reverted', { raw: '0x' })
	const absent = new RevertError('execution reverted')
	expect(json(empty)).toMatchObject({ raw: '0x', code: 3 })
	expect(json(absent)).not.toHaveProperty('raw')
})

it('keeps an explicit zero diagnostic value in the cause instead of deleting it', () => {
	const error = new InternalError('numeric cause', { cause: 0 })
	expect(json(error)).toMatchObject({ cause: 0, code: -32603, details: '0' })
	expect(error.walk()).toBe(0)
})
