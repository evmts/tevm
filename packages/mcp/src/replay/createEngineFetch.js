import { keccak256, padHex, toHex } from 'viem'

/** Storage root of an empty account. The engine refuses to create a contract over any other root. */
const EMPTY_STORAGE_ROOT = '0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421'

const MAX_HASHES = 1_000
/** @type {Map<import('viem').Hex, import('viem').Hex>} */
const hashes = new Map()

/**
 * Hashes contract code once per process. Replays ask for the same few contracts many times.
 * @param {import('viem').Hex} code
 */
const hashCode = (code) => {
	const known = hashes.get(code)
	if (known) return known
	if (hashes.size >= MAX_HASHES) hashes.clear()
	const hash = keccak256(code)
	hashes.set(code, hash)
	return hash
}

/**
 * Answers the engine's upstream requests from a state reader instead of a network. The engine loads no state any
 * other way, so a run cannot read anything the reader does not provide.
 *
 * The real parent header is served, because the engine answers `BLOCKHASH` from it. It uses the given hash when the
 * header has every field of the fork, and computes another one when a field is missing. The engine also needs a parent
 * that is older than the replayed block, so the parent is served one second earlier when both share a timestamp. That
 * happens on chains with sub-second blocks, and contracts cannot observe it.
 *
 * @param {import('./types.js').StateReader} reader - State before the replayed block.
 * @param {import('./types.js').BlockEnvironment} block - Replayed block.
 * @returns {typeof globalThis.fetch} A `fetch` that never touches the network.
 *
 * @example
 * ```js
 * import { createEngineFetch } from './createEngineFetch.js'
 *
 * const fetch = createEngineFetch(reader, block)
 * ```
 */
export const createEngineFetch = (reader, block) => {
	const before = BigInt(block.timestamp) - 1n
	const parent = {
		...block.parent,
		hash: block.parentHash,
		...(BigInt(block.parent['timestamp'] ?? '0x0') > before ? { timestamp: toHex(before) } : {}),
	}
	/** @type {Record<string, (params: any[]) => Promise<unknown>>} */
	const methods = {
		eth_getBlockByNumber: async () => parent,
		eth_getCode: async ([address]) => (await reader.account(address)).code,
		eth_getBalance: async ([address]) => (await reader.account(address)).balance,
		eth_getTransactionCount: async ([address]) => (await reader.account(address)).nonce,
		eth_getStorageAt: async ([address, slot]) => reader.storage(address, padHex(slot, { size: 32 })),
		eth_getProof: async ([address, slots]) => {
			const [account, values] = await Promise.all([
				reader.account(address),
				Promise.all(
					/** @type {import('viem').Hex[]} */ (slots).map((slot) =>
						reader.storage(address, padHex(slot, { size: 32 })),
					),
				),
			])
			return {
				address,
				balance: account.balance,
				nonce: account.nonce,
				codeHash: hashCode(account.code),
				storageHash: EMPTY_STORAGE_ROOT,
				accountProof: [],
				storageProof: values.map((value, index) => ({
					key: slots[index],
					value: toHex(BigInt(value)),
					proof: [],
				})),
			}
		},
	}
	/** @param {unknown} _url @param {{body?: unknown}} [init] */
	const answer = async (_url, init) => {
		const raw = init?.body
		const { id, method, params } = JSON.parse(
			typeof raw === 'string' ? raw : new TextDecoder().decode(/** @type {Uint8Array} */ (raw)),
		)
		const handler = Object.hasOwn(methods, method) ? methods[method] : undefined
		/** @type {Record<string, unknown>} */
		let reply
		try {
			if (!handler) throw new Error(`${method} is not available in a replay`)
			reply = { result: await handler(params) }
		} catch (error) {
			reply = { error: { code: -32000, message: error instanceof Error ? error.message : String(error) } }
		}
		return new Response(JSON.stringify({ jsonrpc: '2.0', id, ...reply }), {
			headers: { 'content-type': 'application/json' },
		})
	}
	return /** @type {typeof globalThis.fetch} */ (answer)
}
