import { getAddress } from 'viem'

const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const ADDRESS_HEX_RE = /^0x[0-9a-fA-F]{40}$/
const BYTES32_HEX_RE = /^0x[0-9a-fA-F]{64}$/

/**
 * @typedef {{token: string, from: string, to: string, amount: bigint}} AssetTransfer
 */

/**
 * Extracts ERC-20 `Transfer` events and native value transfers from one mined call.
 * ERC-721 transfers carry a fourth indexed topic and are skipped.
 *
 * @param {{from: string, to?: string, value?: bigint, success: boolean, logs: Array<{address: string, topics: string[], data: string}>}} execution - Mined call and its logs.
 * @returns {AssetTransfer[]} Ordered transfers, with `token: 'ETH'` for native value.
 *
 * @example
 * ```js
 * import { collectAssetChanges } from './collectAssetChanges.js'
 *
 * const transfers = collectAssetChanges({ from, to, success: true, logs: receipt.logs })
 * ```
 */
export const collectAssetChanges = (execution) => {
	/** @type {AssetTransfer[]} */
	const transfers = []
	if (!execution.success) return transfers
	if (execution.to && execution.value && execution.value > 0n) {
		transfers.push({
			token: 'ETH',
			from: getAddress(execution.from),
			to: getAddress(execution.to),
			amount: execution.value,
		})
	}
	for (const log of execution.logs) {
		const [topic, fromTopic, toTopic] = log.topics
		if (log.topics.length !== 3 || topic?.toLowerCase() !== transferTopic || !fromTopic || !toTopic) continue
		if (
			!ADDRESS_HEX_RE.test(log.address) ||
			!BYTES32_HEX_RE.test(fromTopic) ||
			!BYTES32_HEX_RE.test(toTopic) ||
			!BYTES32_HEX_RE.test(log.data)
		) {
			continue
		}
		transfers.push({
			token: getAddress(log.address),
			from: getAddress(`0x${fromTopic.slice(-40)}`),
			to: getAddress(`0x${toTopic.slice(-40)}`),
			amount: BigInt(log.data),
		})
	}
	return transfers
}
