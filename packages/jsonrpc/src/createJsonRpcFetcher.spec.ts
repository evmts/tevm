import { createPublicClient, custom, RpcError, RpcRequestError } from 'viem'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createJsonRpcFetcher } from './index.js'

describe('createJsonRpcFetcher', () => {
	let mockClient: any
	let jsonRpcFetcher: any

	beforeEach(() => {
		mockClient = {
			request: vi.fn(),
		}
		jsonRpcFetcher = createJsonRpcFetcher(mockClient)
	})

	it('should return a valid JSON-RPC response when the request succeeds', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
			params: ['latest', false],
			id: 1,
		}
		const mockResponse = { number: '0x1b4' }

		mockClient.request.mockResolvedValueOnce(mockResponse)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			result: mockResponse,
			id: 1,
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('should return a JSON-RPC error response when the request fails with a known error', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
			params: ['latest', false],
			id: 1,
		}
		const mockError = {
			code: -32601,
			message: 'Method not found',
			data: { method: 'eth_getBlockByNumber' },
		}

		mockClient.request.mockRejectedValueOnce(mockError)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			error: {
				code: mockError.code,
				message: mockError.message,
				data: mockError.data,
			},
			id: 1,
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('should return a JSON-RPC error response when the request fails with an unknown error', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
			params: ['latest', false],
			id: 1,
		}
		const mockError = new Error('Unknown error')

		mockClient.request.mockRejectedValueOnce(mockError)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			error: {
				code: -32000,
				message: 'Unknown error',
			},
			id: 1,
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('should return a JSON-RPC response without params and id if they are not provided in the request', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
		}
		const mockResponse = { number: '0x1b4' }

		mockClient.request.mockResolvedValueOnce(mockResponse)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			result: mockResponse,
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('should use default error message when error has code but no message', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
			params: ['latest', false],
			id: 1,
		}
		const mockError = {
			code: -32601,
			// no message property
		}

		mockClient.request.mockRejectedValueOnce(mockError)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			error: {
				code: mockError.code,
				message: 'Unknown error in jsonrpc request',
			},
			id: 1,
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('should handle errors correctly with minimal request parameters', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
			// no params or id
		}
		const mockError = {
			code: -32000,
			message: 'Some error',
		}

		mockClient.request.mockRejectedValueOnce(mockError)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			error: {
				code: mockError.code,
				message: mockError.message,
			},
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('should handle unknown errors correctly with minimal request parameters', async () => {
		const mockRequest = {
			method: 'eth_getBlockByNumber',
			// no params or id
		}
		// An error that doesn't have the code property
		const mockError = new Error('Some unexpected error')

		mockClient.request.mockRejectedValueOnce(mockError)

		const result = await jsonRpcFetcher.request(mockRequest)

		expect(result).toEqual({
			jsonrpc: '2.0',
			method: mockRequest.method,
			error: {
				code: -32000,
				message: 'Some unexpected error',
			},
		})

		expect(mockClient.request).toHaveBeenCalledWith(mockRequest)
	})

	it('coerces numeric string error codes and falls back to -32000 for non-finite codes', async () => {
		mockClient.request.mockRejectedValueOnce({ code: '-32602', message: 'Invalid params' })
		expect(await jsonRpcFetcher.request({ method: 'eth_call', id: 2 })).toEqual({
			jsonrpc: '2.0',
			method: 'eth_call',
			error: { code: -32602, message: 'Invalid params' },
			id: 2,
		})

		mockClient.request.mockRejectedValueOnce({ code: 'not-a-number', message: 'Bad code' })
		expect(await jsonRpcFetcher.request({ method: 'eth_call', id: 3 })).toEqual({
			jsonrpc: '2.0',
			method: 'eth_call',
			error: { code: -32000, message: 'Bad code' },
			id: 3,
		})
	})

	it('handles non-Error primitive rejections cleanly', async () => {
		mockClient.request.mockRejectedValueOnce('raw failure')
		expect(await jsonRpcFetcher.request({ method: 'eth_blockNumber' })).toEqual({
			jsonrpc: '2.0',
			method: 'eth_blockNumber',
			error: { code: -32000, message: 'Unknown error in jsonrpc request' },
		})
	})
})

describe('provider error codes', () => {
	const request = { jsonrpc: '2.0', method: 'eth_call', params: [], id: 0 } as const
	const checkCode = async (code: unknown, expected: number) => {
		const fetcher = createJsonRpcFetcher({
			request: async () => {
				throw { code, message: 'bad', data: { amount: 42n } }
			},
		})
		const response = await fetcher.request(request)
		const envelope = {
			jsonrpc: '2.0',
			method: 'eth_call',
			id: 0,
			error: { code: expected, message: 'bad', data: { amount: '42' } },
		}
		expect(response).toStrictEqual(envelope)
		expect(JSON.parse(JSON.stringify(response))).toStrictEqual(envelope)
	}

	it.each([null, '', 1.5, '1.5', Symbol('code'), false, NaN, Infinity, '-Infinity', '0x10', '1e3', ' 42 '])(
		'falls back to -32000 for malformed code %o',
		async (code) => checkCode(code, -32000),
	)

	it.each([Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER])(
		'preserves the safe integer boundary %i and rejects the next integer in both representations',
		async (limit) => {
			const outside = limit + Math.sign(limit)
			await checkCode(limit, limit)
			await checkCode(String(limit), limit)
			await checkCode(outside, -32000)
			await checkCode(String(outside), -32000)
		},
	)
})

it('returns deeply nested provider error data unchanged alongside its code and message', async () => {
	const createError = () => ({
		code: -32602,
		message: 'Invalid params',
		data: {
			reason: { path: ['params', 0, 'value'], expected: { type: 'quantity', nullable: false } },
			attempts: [
				{ gas: '0x0', output: null },
				{ gas: '0x5208', output: '' },
			],
			retries: 0,
		},
	})
	const fetcher = createJsonRpcFetcher({
		request: async () => {
			throw createError()
		},
	})
	const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_call', params: [], id: 1 })
	const expected = { jsonrpc: '2.0', method: 'eth_call', id: 1, error: createError() }
	expect(response).toEqual(expected)
	expect(JSON.parse(JSON.stringify(response))).toEqual(expected)
})

it.each([0, '', null])('preserves falsy results for the falsy request id %j', async (id) => {
	for (const result of [0, false, '', null]) {
		const fetcher = createJsonRpcFetcher({ request: vi.fn().mockResolvedValueOnce(result) })
		const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_call', params: [], id })
		expect(JSON.parse(JSON.stringify(response))).toEqual({ jsonrpc: '2.0', method: 'eth_call', id, result })
	}
})

describe('unrepresentable provider diagnostics', () => {
	const circular: unknown[] = []
	circular.push(circular)
	const badParams = { code: -32602, message: 'bad params' }
	const failure = { code: -32001, message: 'failure' }

	it.each([
		{ reason: 'circular data', id: null, error: badParams, data: circular },
		{ reason: 'undefined', id: '', error: failure, data: undefined },
		{ reason: 'a symbol', id: '', error: failure, data: Symbol('diagnostic') },
		{
			reason: 'a throwing toJSON',
			error: failure,
			id: 0,
			data: {
				toJSON() {
					throw new Error('not serializable')
				},
			},
		},
	])('omits $reason and preserves the rest of the error', async ({ id, error, data }) => {
		const fetcher = createJsonRpcFetcher({
			request: async () => {
				throw { ...error, data }
			},
		})
		const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_call', params: [], id })
		const envelope = { jsonrpc: '2.0', method: 'eth_call', id, error }
		expect(response).toStrictEqual(envelope)
		expect(JSON.parse(JSON.stringify(response))).toStrictEqual(envelope)
	})
})

it('keeps the error envelope when reading provider diagnostics throws', async () => {
	const fetcher = createJsonRpcFetcher({
		request: async () => {
			throw {
				code: -32603,
				message: 'failure',
				get data() {
					throw new Error('unavailable diagnostics')
				},
			}
		},
	})
	const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_call', id: 0, params: [] })
	expect(JSON.parse(JSON.stringify(response))).toEqual({
		jsonrpc: '2.0',
		method: 'eth_call',
		id: 0,
		error: { code: -32603, message: 'failure' },
	})
})

it('survives hostile throwing cause/code/message getters and normalizes primitive data types', async () => {
	const throwingCause = Object.create(RpcRequestError.prototype)
	Object.defineProperty(throwingCause, 'cause', {
		get() {
			throw new Error('boom cause')
		},
	})
	Object.defineProperty(throwingCause, 'message', {
		get() {
			throw new Error('boom message')
		},
	})
	Object.defineProperty(throwingCause, 'code', {
		get() {
			throw new Error('boom code')
		},
	})
	const fetcher = createJsonRpcFetcher({
		request: async () => {
			throw throwingCause
		},
	})
	expect(await fetcher.request({ jsonrpc: '2.0', method: 'eth_call', id: 1, params: [] })).toEqual({
		jsonrpc: '2.0',
		method: 'eth_call',
		id: 1,
		error: { code: -32000, message: 'Unknown error in jsonrpc request' },
	})

	const throwingRpcErr = Object.create(RpcError.prototype)
	Object.defineProperty(throwingRpcErr, 'cause', {
		get() {
			throw new Error('rpc cause boom')
		},
	})
	Object.defineProperty(throwingRpcErr, 'message', { value: 'fallback msg' })
	const fetcher2 = createJsonRpcFetcher({
		request: async () => {
			throw throwingRpcErr
		},
	})
	expect(await fetcher2.request({ jsonrpc: '2.0', method: 'eth_call', id: 2, params: [] })).toEqual({
		jsonrpc: '2.0',
		method: 'eth_call',
		id: 2,
		error: { code: -32000, message: 'fallback msg' },
	})

	const codelessNonStringMsg = createJsonRpcFetcher({
		request: async () => {
			throw { message: 123 }
		},
	})
	expect(await codelessNonStringMsg.request({ jsonrpc: '2.0', method: 'eth_call', id: 4, params: [] })).toEqual({
		jsonrpc: '2.0',
		method: 'eth_call',
		id: 4,
		error: { code: -32000, message: 'Unknown error in jsonrpc request' },
	})

	for (const [data, expected] of [
		[null, { data: null }],
		[true, { data: true }],
		['0x1234', { data: '0x1234' }],
		[42, { data: 42 }],
		[Number.POSITIVE_INFINITY, {}],
		[99n, { data: '99' }],
	] as const) {
		const f = createJsonRpcFetcher({
			request: async () => {
				throw { code: -0, message: 'zero', data }
			},
		})
		const res = await f.request({ jsonrpc: '2.0', method: 'eth_call', id: 3, params: [] })
		expect(res).toEqual({
			jsonrpc: '2.0',
			method: 'eth_call',
			id: 3,
			error: { code: 0, message: 'zero', ...expected },
		})
	}
})

describe('viem provider envelopes', () => {
	const request = { jsonrpc: '2.0', method: 'eth_call', params: [], id: 0 } as const
	const base = { jsonrpc: '2.0', method: 'eth_call', id: 0 }

	it.each([
		{ code: 3, data: '0x08c379a0' },
		{ code: -32601, data: { method: 'eth_call' } },
		{ code: -32602, data: null },
		{ code: 4001, data: 'declined' },
		{ code: '-32602', data: { reason: 'amount' } },
	])('preserves provider diagnostics for code $code across nested custom transports', async ({ code, data }) => {
		const error = { code, message: 'provider failure', data }
		const provider = {
			request: async () => {
				throw error
			},
		}
		const client = createPublicClient({ transport: custom(provider, { retryCount: 0 }) })
		const nested = createPublicClient({ transport: custom(client, { retryCount: 0 }) })
		for (const source of [client, nested]) {
			const response = await createJsonRpcFetcher(source).request(request)
			expect(JSON.parse(JSON.stringify(response))).toEqual({ ...base, error: { ...error, code: Number(code) } })
		}
	})

	it('emits a result even when the provider resolves undefined', async () => {
		const client = custom({ request: async () => undefined })({})
		const response = await createJsonRpcFetcher(client).request(request)
		expect(JSON.parse(JSON.stringify(response))).toEqual({ ...base, result: null })
	})

	it.each([31, 32, 33])('reads at most 32 causes from %i viem wrappers', async (depth) => {
		const provider = { code: -32602, message: 'invalid argument', data: { index: 0 } }
		let reads = 0
		const wrap = (cause: unknown, index: number) => {
			const error = new RpcError(new Error('inner'), { code: -32603, shortMessage: `wrapper ${index}` })
			Object.defineProperty(error, 'cause', {
				get() {
					reads++
					return cause
				},
			})
			return error
		}
		const first = wrap(provider, 1)
		let outer = first
		for (let i = 2; i <= depth; i++) outer = wrap(outer, i)
		const client = createJsonRpcFetcher({
			request: async () => {
				throw outer
			},
		})
		const response = await client.request(request)
		expect(reads).toBe(Math.min(depth, 32))
		const error = depth === 33 ? { code: first.code, message: first.message } : provider
		expect(JSON.parse(JSON.stringify(response))).toEqual({ ...base, error })
	})

	it('retains a directly supplied viem error with a codeless, invalid or cyclic cause', async () => {
		const error = new RpcError(new Error('inner'), { code: -32603, shortMessage: 'outer' })
		const client = createJsonRpcFetcher({
			request: async () => {
				throw error
			},
		})
		for (const cause of [error.cause, { code: 'ECONNRESET' }, null, error]) {
			Object.defineProperty(error, 'cause', { value: cause, configurable: true })
			const response = await client.request(request)
			expect(JSON.parse(JSON.stringify(response))).toEqual({ ...base, error: { code: -32603, message: error.message } })
		}
	})
})
