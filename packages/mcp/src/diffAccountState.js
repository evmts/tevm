/**
 * @typedef {{balance: string, nonce: number, code?: string, storage?: Record<string, string>}} AccountState
 */

/**
 * Builds a prestateTracer `diffMode` result: `pre` keeps changed accounts, `post` keeps only changed fields.
 *
 * @param {Record<string, AccountState>} pre - State before execution.
 * @param {Record<string, AccountState>} post - State after execution.
 * @returns {{pre: Record<string, AccountState>, post: Record<string, Partial<AccountState>>}} The state diff.
 *
 * @example
 * ```js
 * import { diffAccountState } from './diffAccountState.js'
 *
 * diffAccountState({ [a]: { balance: '0x1', nonce: 0 } }, { [a]: { balance: '0x2', nonce: 0 } })
 * // { pre: { [a]: { balance: '0x1', nonce: 0 } }, post: { [a]: { balance: '0x2' } } }
 * ```
 */
export const diffAccountState = (pre, post) => {
	/** @type {Record<string, AccountState>} */
	const changedPre = {}
	/** @type {Record<string, Partial<AccountState>>} */
	const changedPost = {}
	for (const [address, before] of Object.entries(pre)) {
		const after = post[address]
		if (!after) continue
		/** @type {Partial<AccountState>} */
		const delta = {}
		if (after.balance !== before.balance) delta.balance = after.balance
		if (after.nonce !== before.nonce) delta.nonce = after.nonce
		if ((after.code ?? '0x') !== (before.code ?? '0x')) delta.code = after.code ?? '0x'
		const storage = Object.fromEntries(
			Object.entries(after.storage ?? {}).filter(([key, value]) => before.storage?.[key] !== value),
		)
		if (Object.keys(storage).length > 0) delta.storage = storage
		if (Object.keys(delta).length === 0) continue
		changedPre[address] = before
		changedPost[address] = delta
	}
	return { pre: changedPre, post: changedPost }
}
