import { describe, expect, it } from 'vitest'
import { guardNulBytes } from './guardNulBytes.js'

describe('guardNulBytes', () => {
	it('answers a request with a NUL byte with a parse error and never calls the backend', () => {
		const seen: string[] = []
		const rpc = guardNulBytes((json) => {
			seen.push(json)
			return 'ok'
		})
		expect(JSON.parse(rpc('{"id":1,"method":"eth_chainId\0"}') as string)).toEqual({
			jsonrpc: '2.0',
			id: null,
			error: { code: -32700, message: 'Parse error' },
		})
		expect(seen).toEqual([])
		expect(rpc('{"id":1}')).toBe('ok')
		expect(seen).toEqual(['{"id":1}'])
	})
})
