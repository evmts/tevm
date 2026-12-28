import { RpcError, RpcRequestError } from 'viem'

/**
 * JSON replacer converting BigInts into decimal strings.
 * @param {string} _key
 * @param {unknown} value
 */
const serializeBigInt = (_key, value) => (typeof value === 'bigint' ? value.toString() : value)

/** Bigints in provider diagnostics use decimal strings. Omit data that cannot be represented as JSON.
 * @param {{data?: unknown}} error
 * @returns {{data?: unknown}}
 */
function errorData(error) {
	try {
		const raw = error.data
		if (raw === undefined) return {}
		if (raw === null || typeof raw === 'string' || typeof raw === 'boolean') return { data: raw }
		if (typeof raw === 'number') return Number.isFinite(raw) ? { data: raw } : {}
		if (typeof raw === 'bigint') return { data: raw.toString() }
		const json = JSON.stringify(raw, serializeBigInt)
		return json === undefined ? {} : { data: JSON.parse(json) }
	} catch {
		return {}
	}
}

/**
 * @param {unknown} value
 * @returns {number | undefined}
 */
function rpcCode(value) {
	const parsed = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value
	return typeof parsed === 'number' && Number.isSafeInteger(parsed) ? (parsed === 0 ? 0 : parsed) : undefined
}

/**
 * HTTP transports keep the envelope in RpcRequestError.cause. Custom transports
 * can wrap a provider error in one RpcError per client. Keep the wrapper if its
 * cause lacks a usable RPC code. Limit traversal even for cyclic cause chains.
 * @param {unknown} caught
 * @returns {unknown}
 */
function providerError(caught) {
	let current = caught
	try {
		for (let depth = 0; depth < 32 && current instanceof RpcError; depth++) {
			const cause = current.cause
			if (
				!(cause instanceof RpcRequestError) &&
				(typeof cause !== 'object' || cause === null || !('code' in cause) || rpcCode(cause.code) === undefined)
			)
				break
			current = cause
		}
		if (current instanceof RpcRequestError) return current.cause
	} catch {
		/* A throwing getter leaves the last accessible error intact. */
	}
	return current
}

/**
 * Safely extract a JSON-RPC error object from a caught exception, protecting against throwing
 * property getters, unsafe numeric codes, `-0`, and codeless wrapped objects.
 * @param {unknown} caught
 * @returns {{code: number; message: string; data?: unknown}}
 */
function extractRpcError(caught) {
	const unwrapped = providerError(caught)
	const fallbackMessage = (() => {
		try {
			if (caught instanceof Error && typeof caught.message === 'string') return caught.message
		} catch {
			/* ignore throwing message getter */
		}
		return 'Unknown error in jsonrpc request'
	})()
	if (typeof unwrapped === 'object' && unwrapped !== null) {
		try {
			const record = /** @type {Record<string, unknown>} */ (unwrapped)
			if ('code' in record) {
				const rawMessage = record['message']
				const message = typeof rawMessage === 'string' ? rawMessage : 'Unknown error in jsonrpc request'
				return {
					code: rpcCode(record['code']) ?? -32000,
					message,
					...('data' in record ? errorData(record) : {}),
				}
			}
			const rawMessage = record['message']
			if (typeof rawMessage === 'string') return { code: -32000, message: rawMessage }
		} catch {
			return { code: -32000, message: fallbackMessage }
		}
	}
	return { code: -32000, message: fallbackMessage }
}

/**
 * Adapts a viem client to return JSON-RPC envelopes. A missing result becomes `null`.
 * Provider errors retain their code, message and optional data across HTTP and custom transports.
 * Diagnostic bigints use decimal strings. The adapter omits data it cannot serialize.
 * @deprecated Use a native JSON-RPC client for new integrations.
 * @see https://ethereum.org/en/developers/docs/apis/json-rpc/
 * @param {{request: import('viem').EIP1193RequestFn}} client
 * @returns {import("./JsonRpcClient.js").JsonRpcClient} Client returning the full JSON-RPC response
 * @example
 * ```typescript
 * import { createJsonRpcFetcher } from '@tevm/jsonrpc'
 * import { createPublicClient, custom } from 'viem'
 *
 * const client = createPublicClient({ transport: custom({ request: async () => '0x0' }) })
 * const fetcher = createJsonRpcFetcher(client)
 * const response = await fetcher.request({ jsonrpc: '2.0', method: 'eth_blockNumber', params: [], id: 1 })
 * ```
 */
export const createJsonRpcFetcher = (client) => {
	return {
		request: async (request) => {
			try {
				const result = await client.request(request)
				return {
					jsonrpc: '2.0',
					method: request.method,
					result: result ?? null,
					...(request.id !== undefined ? { id: request.id } : {}),
				}
			} catch (caught) {
				return {
					jsonrpc: '2.0',
					method: request.method,
					error: extractRpcError(caught),
					...(request.id !== undefined ? { id: request.id } : {}),
				}
			}
		},
	}
}
