/**
 * @typedef {{balance: string, nonce: number | bigint, code?: string, storage?: Record<string, string>}} AccountState
 */

const ZERO_WORD = `0x${'0'.repeat(64)}`

/**
 * @param {string} a
 * @param {string} b
 */
const sameQuantity = (a, b) => {
	try {
		return BigInt(a) === BigInt(b)
	} catch {
		return a.toLowerCase() === b.toLowerCase()
	}
}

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
	const addresses = new Set([...Object.keys(pre), ...Object.keys(post)])
	for (const address of addresses) {
		const before = pre[address]
		const after = post[address]
		if (!before) {
			if (after) changedPost[address] = after
			continue
		}
		if (!after) continue
		/** @type {Partial<AccountState>} */
		const delta = {}
		if (!sameQuantity(after.balance, before.balance)) delta.balance = after.balance
		if (BigInt(after.nonce) !== BigInt(before.nonce)) delta.nonce = after.nonce
		if ((after.code ?? '0x').toLowerCase() !== (before.code ?? '0x').toLowerCase()) delta.code = after.code ?? '0x'
		const storageKeys = new Set([...Object.keys(before.storage ?? {}), ...Object.keys(after.storage ?? {})])
		/** @type {Record<string, string>} */
		const storage = {}
		for (const key of storageKeys) {
			const prevVal = before.storage?.[key] ?? ZERO_WORD
			const nextVal = after.storage?.[key] ?? ZERO_WORD
			if (prevVal.toLowerCase() !== nextVal.toLowerCase()) storage[key] = nextVal
		}
		if (Object.keys(storage).length > 0) delta.storage = storage
		if (Object.keys(delta).length === 0) continue
		changedPre[address] = before
		changedPost[address] = delta
	}
	return { pre: changedPre, post: changedPost }
}
