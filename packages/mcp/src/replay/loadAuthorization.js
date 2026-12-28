import { toHex } from 'viem'
import { recoverAuthorizationAddress } from 'viem/utils'

/**
 * Reads the EIP-7702 authorizations of a transaction and recovers who signed them. Entries for another chain or with
 * an invalid signature are only counted, because they still cost gas.
 *
 * @param {any} tx - JSON-RPC transaction.
 * @param {number} chainId - Chain ID.
 * @returns {Promise<import('./types.js').SignedAuthorizations | undefined>} `undefined` when there are none.
 *
 * @example
 * ```js
 * import { loadAuthorization } from './loadAuthorization.js'
 *
 * await loadAuthorization({ authorizationList: [] }, 1) // undefined
 * ```
 */
export const loadAuthorization = async (tx, chainId) => {
	/** @type {any[]} */
	const list = tx.authorizationList ?? []
	if (list.length === 0) return undefined
	const entries = await Promise.all(
		list.map(async (item) => {
			if (BigInt(item.chainId) !== 0n && Number(item.chainId) !== chainId) return []
			const signer = await recoverAuthorizationAddress({
				authorization: {
					address: item.address,
					chainId: Number(item.chainId),
					nonce: Number(item.nonce),
					r: item.r,
					s: item.s,
					yParity: Number(item.yParity),
				},
			}).catch(() => undefined)
			if (!signer) return []
			const lower = /** @type {import('viem').Address} */ (signer.toLowerCase())
			return [{ signer: lower, delegate: item.address, nonce: toHex(BigInt(item.nonce)) }]
		}),
	)
	return { count: list.length, senderNonce: toHex(BigInt(tx.nonce) + 1n), entries: entries.flat() }
}
