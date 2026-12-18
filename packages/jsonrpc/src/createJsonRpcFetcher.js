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
 * Safely extract a JSON-RPC error object from a caught exception, protecting against throwing
 * property getters, unsafe numeric codes, `-0`, and codeless wrapped objects.
 * @param {unknown} caught
 * @returns {{code: number; message: string; data?: unknown}}
 */
function extractRpcError(caught) {
	/** @type {unknown} */
	let unwrapped = caught
	try {
		const transport = caught instanceof RpcError && caught.cause instanceof RpcRequestError ? caught.cause : caught
		unwrapped = transport instanceof RpcRequestError ? transport.cause : caught
	} catch {
		unwrapped = caught
	}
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
				const rawCode = record['code']
				const parsed = typeof rawCode === 'string' && /^-?\d+$/.test(rawCode) ? Number(rawCode) : rawCode
				const code = typeof parsed === 'number' && Number.isSafeInteger(parsed) ? (parsed === 0 ? 0 : parsed) : -32000
				return {
					code,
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
 * @deprecated
 * Adapts a viem client to return JSON-RPC envelopes. Provider failures retain integer codes and messages. Diagnostic bigints use decimal strings. Unserializable data is omitted.
 * Used currently as an adapter to avoid refactoring existing code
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
					result,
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
