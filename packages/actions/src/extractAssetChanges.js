import { getAddress, hexToBigInt, slice } from 'viem'

const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
/** Pseudo-address of native value transfer logs emitted by `eth_simulateV1` with `traceTransfers`. */
const nativeLogAddress = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

/**
 * Decode a Transfer log, using the last topic for ERC-721 token IDs.
 * @param {import('./SimulateResult.js').SimulateLog} log
 * @returns {import('./SimulateResult.js').AssetChange | undefined}
 */
function fromTransferLog({ address, topics, data }) {
	const [topic, fromTopic, toTopic, idTopic] = topics
	if (topic?.toLowerCase() !== transferTopic || fromTopic === undefined || toTopic === undefined) return undefined
	const from = getAddress(slice(fromTopic, 12))
	const to = getAddress(slice(toTopic, 12))
	if (address.toLowerCase() === nativeLogAddress) {
		if (data.length < 66) return undefined
		return { type: 'native', from, to, amount: hexToBigInt(slice(data, 0, 32)) }
	}
	if (idTopic !== undefined)
		return { type: 'erc721', token: getAddress(address), from, to, tokenId: hexToBigInt(idTopic) }
	if (data.length < 66) return undefined
	return { type: 'erc20', token: getAddress(address), from, to, amount: hexToBigInt(slice(data, 0, 32)) }
}

/**
 * Extract transfers from logs, falling back to call value for native transfers.
 * @param {import('./SimulateOutcome.js').PreparedCall} call
 * @param {import('./SimulateOutcome.js').SimulateOutcome} outcome
 * @returns {import('./SimulateResult.js').AssetChange[]}
 */
export function extractAssetChanges(call, outcome) {
	if (!outcome.success) return []
	/** @type {import('./SimulateResult.js').AssetChange[]} */
	const changes = []
	for (const log of outcome.logs) {
		const change = fromTransferLog(log)
		if (change !== undefined) changes.push(change)
	}
	const hasNativeLogs = changes.some((change) => change.type === 'native')
	if (!hasNativeLogs && call.value && call.to !== undefined)
		changes.unshift({ type: 'native', from: getAddress(call.from), to: getAddress(call.to), amount: call.value })
	return changes
}
