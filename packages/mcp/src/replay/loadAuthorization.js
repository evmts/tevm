import { toHex } from 'viem'
import { recoverAuthorizationAddress } from 'viem/utils'

/** EIP-7702 gas for each authorization, and the part returned when the account already exists. */
const GAS_PER_AUTHORIZATION = 25_000n
const REFUND_PER_EXISTING_ACCOUNT = 12_500n

/**
 * Works out what the EIP-7702 authorizations of a transaction do, because the engine's tracer ignores them. Invalid
 * authorizations have no effect, but they still cost gas.
 *
 * @param {any} tx - JSON-RPC transaction.
 * @param {number} chainId - Chain ID.
 * @param {import('./types.js').StateReader} reader - State before the block.
 * @returns {Promise<import('./types.js').ReplayAuthorization | undefined>} `undefined` when there are none.
 *
 * @example
 * ```js
 * import { loadAuthorization } from './loadAuthorization.js'
 *
 * await loadAuthorization({ authorizationList: [] }, 1, reader) // undefined
 * ```
 */
export const loadAuthorization = async (tx, chainId, reader) => {
	/** @type {any[]} */
	const list = tx.authorizationList ?? []
	if (list.length === 0) return undefined
	/** @type {Map<string, {address: import('viem').Address, code: import('viem').Hex, nonce: import('viem').Hex}>} */
	const accounts = new Map()
	/** @type {Set<import('viem').Address>} */
	const warm = new Set()
	let refund = 0n
	for (const item of list) {
		if (BigInt(item.chainId) !== 0n && Number(item.chainId) !== chainId) continue
		const recovered = await recoverAuthorizationAddress({
			authorization: {
				address: item.address,
				chainId: Number(item.chainId),
				nonce: Number(item.nonce),
				r: item.r,
				s: item.s,
				yParity: Number(item.yParity),
			},
		}).catch(() => undefined)
		if (!recovered) continue
		const address = /** @type {import('viem').Address} */ (recovered.toLowerCase())
		warm.add(address)
		const before = await reader.account(address)
		const isSender = address === tx.from.toLowerCase()
		const nonce = accounts.get(address)?.nonce ?? (isSender ? toHex(BigInt(tx.nonce) + 1n) : before.nonce)
		// A higher nonce is accepted, because an earlier transaction in the block can have raised it.
		if (BigInt(item.nonce) < BigInt(nonce)) continue
		if (before.code !== '0x' && !before.code.startsWith('0xef0100')) continue
		if (BigInt(before.nonce) > 0n || BigInt(before.balance) > 0n || before.code !== '0x')
			refund += REFUND_PER_EXISTING_ACCOUNT
		accounts.set(address, {
			address,
			code: BigInt(item.address) === 0n ? '0x' : `0xef0100${item.address.slice(2).toLowerCase()}`,
			nonce: toHex(BigInt(item.nonce) + 1n),
		})
	}
	return {
		gas: toHex(GAS_PER_AUTHORIZATION * BigInt(list.length)),
		refund: toHex(refund),
		warm: [...warm],
		accounts: [...accounts.values()],
	}
}
