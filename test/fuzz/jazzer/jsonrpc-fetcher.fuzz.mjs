import { FuzzedDataProvider } from '@jazzer.js/core'
import { createJsonRpcFetcher } from '@tevm/jsonrpc'

/**
 * Coverage-guided LibFuzzer target for @tevm/jsonrpc createJsonRpcFetcher:
 * verifies it never throws, always produces a strictly JSON-serializable 2.0 envelope,
 * and prevents BigInt or circular `error.data` from escaping.
 * @param {Buffer} data
 */
export async function fuzz(data) {
	const provider = new FuzzedDataProvider(data)
	const shouldThrow = provider.consumeBoolean()
	const hasId = provider.consumeBoolean()
	const id = provider.consumeIntegral(4, true)
	const method = provider.consumeString(24) || 'eth_blockNumber'
	const code = provider.consumeIntegral(4, true)
	const errorDataKind = provider.consumeIntegralInRange(0, 4)
	const bigVal = provider.consumeBigIntegral(8, true)
	const message = provider.consumeRemainingAsString()

	const makeErrorData = () => {
		if (errorDataKind === 0) return undefined
		if (errorDataKind === 1) return message
		if (errorDataKind === 2) return { amount: bigVal, detail: message }
		if (errorDataKind === 3) {
			/** @type {Record<string, unknown>} */
			const cyclic = { detail: message }
			cyclic.self = cyclic
			return cyclic
		}
		/** @type {Record<string, unknown>} */
		const mixed = { amount: bigVal }
		mixed.loop = mixed
		return mixed
	}

	const fetcher = createJsonRpcFetcher({
		request: async () => {
			if (shouldThrow) {
				const errData = makeErrorData()
				throw errData === undefined ? { code, message } : { code, message, data: errData }
			}
			return message
		},
	})

	const response = await fetcher.request({
		method,
		...(hasId ? { id } : {}),
	})
	if (response.jsonrpc !== '2.0') {
		throw new Error(`Invalid jsonrpc version: ${String(response.jsonrpc)}`)
	}
	// Every returned envelope must be strictly JSON-serializable (no BigInt or cycles escaping).
	const serialized = JSON.stringify(response)
	if (typeof serialized !== 'string') {
		throw new Error('JSON-RPC response was not JSON-serializable')
	}
	if (shouldThrow) {
		if (!('error' in response) || !Number.isFinite(response.error.code)) {
			throw new Error(`Malformed error response: ${serialized}`)
		}
		if (errorDataKind >= 2 && 'data' in response.error && response.error.data !== undefined) {
			// If data survived, verify it contains no BigInt/cycle (already proved by JSON.stringify above).
			JSON.parse(serialized)
		}
	} else if (!('result' in response)) {
		throw new Error(`Missing result field: ${serialized}`)
	}
}
