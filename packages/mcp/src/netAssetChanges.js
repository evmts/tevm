/**
 * Sums transfers into a signed balance delta per token and holder.
 *
 * @param {ReadonlyArray<{token: string, from: string, to: string, amount: bigint}>} transfers - Ordered transfers.
 * @returns {Array<{token: string, holder: string, delta: bigint}>} Non-zero deltas sorted deterministically by token and holder.
 *
 * @example
 * ```js
 * import { netAssetChanges } from './netAssetChanges.js'
 *
 * netAssetChanges([{ token: 'ETH', from: a, to: b, amount: 5n }])
 * // [{ token: 'ETH', holder: a, delta: -5n }, { token: 'ETH', holder: b, delta: 5n }]
 * ```
 */
export const netAssetChanges = (transfers) => {
	/** @type {Map<string, {token: string, holder: string, delta: bigint}>} */
	const totals = new Map()
	/** @type {(token: string, holder: string, delta: bigint) => void} */
	const add = (token, holder, delta) => {
		const key = `${token.toLowerCase()}:${holder.toLowerCase()}`
		const entry = totals.get(key) ?? { token, holder, delta: 0n }
		entry.delta += delta
		totals.set(key, entry)
	}
	for (const transfer of transfers) {
		add(transfer.token, transfer.from, -transfer.amount)
		add(transfer.token, transfer.to, transfer.amount)
	}
	return Array.from(totals.values())
		.filter((entry) => entry.delta !== 0n)
		.sort((a, b) => {
			const aKey = `${a.token}:${a.holder}`
			const bKey = `${b.token}:${b.holder}`
			return aKey < bKey ? -1 : aKey > bKey ? 1 : 0
		})
}
