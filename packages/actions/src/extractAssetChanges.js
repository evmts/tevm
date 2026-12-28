import { getAddress, hexToBigInt, slice } from 'viem'

const addressTopic = /^0x0{24}[0-9a-fA-F]{40}$/
const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
/** Pseudo-address of native value transfer logs emitted by `eth_simulateV1` with `traceTransfers`. */
const nativeLogAddress = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'

// EIP-7708 emits real protocol logs. Keep them in the event stream.
const protocolLogAddress = '0xfffffffffffffffffffffffffffffffffffffffe'

/**
 * Decode a Transfer log, using the last topic for ERC-721 token IDs.
 * @param {import('./SimulateResult.js').SimulateLog} log
 * @param {boolean} traceTransfers Whether the backend injected native transfer logs.
 * @returns {import('./SimulateResult.js').AssetChange | undefined}
 */
function fromTransferLog({ address, topics, data }, traceTransfers) {
	const [topic, fromTopic, toTopic, idTopic] = topics
	if (topic?.toLowerCase() !== transferTopic || fromTopic === undefined || toTopic === undefined) return undefined
	if (!addressTopic.test(fromTopic) || !addressTopic.test(toTopic)) return undefined
	const from = getAddress(slice(fromTopic, 12))
	const to = getAddress(slice(toTopic, 12))
	const emitter = address.toLowerCase()
	if (
		(emitter === protocolLogAddress || (traceTransfers && emitter === nativeLogAddress)) &&
		topics.length === 3 &&
		data.length === 66
	) {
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
 * @param {boolean} traceTransfers Whether the backend injected native transfer logs.
 * @returns {{ changes: import('./SimulateResult.js').AssetChange[], logs: import('./SimulateResult.js').SimulateLog[] }}
 */
export function extractAssetChanges(call, outcome, traceTransfers) {
	if (!outcome.success) return { changes: [], logs: outcome.logs }
	const logs = []
	/** @type {import('./SimulateResult.js').AssetChange[]} */
	const changes = []
	for (const log of outcome.logs) {
		const change = fromTransferLog(log, traceTransfers)
		if (change?.type !== 'native' || log.address.toLowerCase() !== nativeLogAddress) logs.push(log)
		if (change !== undefined) changes.push(change)
	}
	const hasNativeLogs = changes.some((change) => change.type === 'native')
	if (!hasNativeLogs && call.value && call.to !== undefined)
		changes.unshift({ type: 'native', from: getAddress(call.from), to: getAddress(call.to), amount: call.value })
	return { changes, logs }
}
