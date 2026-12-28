/** Polygon adds this log to every receipt. It records the fee and comes from the node, not from a contract. */
const POLYGON_FEE_LOG = '0x4dfe1bbbcf077ddc3e01291eea2d5c70c2b422b415d95645b9adcfd678cb1d63'

/** @param {Array<{topics: string[], data: string, address: string}>} logs */
const fingerprint = (logs) =>
	JSON.stringify(logs.map(({ address, topics, data }) => [address, topics, data])).toLowerCase()

/**
 * Compares a local run with the mined receipt.
 *
 * @param {import('./types.js').ReplayOutcome} outcome - Local result.
 * @param {{status: string, gasUsed: string, logs: Array<{topics: string[], data: string, address: string}>} | undefined} receipt - Mined
 *   receipt, or `undefined` for a call that was never mined.
 * @param {bigint} [added] - Gas from `chainGas` that the engine does not charge.
 * @returns {{level: import('./types.js').Fidelity, detail: string}} Match level and the reason for it.
 *
 * @example
 * ```js
 * import { compareWithReceipt } from './compareWithReceipt.js'
 *
 * compareWithReceipt({ status: 'reverted', gasUsed: '0x5208', returnData: '0x', logs: [] }, undefined).level // 'unverified'
 * ```
 */
export const compareWithReceipt = (outcome, receipt, added = 0n) => {
	if (!receipt)
		return { level: 'unverified', detail: 'This call was not mined, so there is no receipt to compare with.' }
	const mined = receipt.status === '0x1' ? 'success' : 'reverted'
	if (mined !== outcome.status)
		return { level: 'diverged', detail: `The receipt says ${mined}, but the local run ended in ${outcome.status}.` }
	const [local, chain] = [BigInt(outcome.gasUsed) + added, BigInt(receipt.gasUsed)]
	if (local !== chain)
		return {
			level: 'outcome',
			detail: `Status matches the receipt. Gas used differs: ${local} locally, ${chain} on chain.`,
		}
	if (fingerprint(outcome.logs) !== fingerprint(receipt.logs.filter((log) => log.topics[0] !== POLYGON_FEE_LOG)))
		return { level: 'outcome', detail: 'Status and gas used match the receipt. Event logs differ.' }
	return {
		level: 'exact',
		detail: `Status, gas used (${chain}) and event logs match the receipt.${added === 0n ? '' : ` ${added} gas of that follows this chain's own prices.`}`,
	}
}
