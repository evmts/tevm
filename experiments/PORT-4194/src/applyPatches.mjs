import { SystemError } from './SystemError.mjs'

/** `@evmts/zevm@0.2.0` answers a batch of more than 256 entries with a single "Invalid Request". */
const MAX_BATCH = 256

/** Encode requests as JSON-RPC batches the node accepts. */
export const encodeBatches = (requests) => {
	const batches = []
	for (let i = 0; i < requests.length; i += MAX_BATCH)
		batches.push(JSON.stringify(requests.slice(i, i + MAX_BATCH).map(([method, ...params], j) => ({ jsonrpc: '2.0', id: i + j, method, params }))))
	return batches
}

/** Queue every batch before yielding, so no other caller's request can run between two of them. */
export const sendBatches = async (engine, batches) => {
	const responses = await Promise.all(batches.map((batch) => engine.rpc(batch)))
	return responses.flatMap((response) => JSON.parse(response))
}

/** Encode account patches as JSON-RPC batches. */
export const encodePatches = (patches) => {
	const requests = []
	for (const [address, { balance, nonce, code, storage }] of Object.entries(patches)) {
		if (balance !== undefined) requests.push(['anvil_setBalance', address, balance])
		if (nonce !== undefined) requests.push(['anvil_setNonce', address, nonce])
		if (code !== undefined) requests.push(['anvil_setCode', address, code])
		for (const [slot, value] of Object.entries(storage ?? {})) requests.push(['anvil_setStorageAt', address, slot, value])
	}
	return encodeBatches(requests)
}

/** Send encoded patches, and restore the node when any entry is rejected. */
export const applyBatches = async (engine, batches) => {
	if (batches.length === 0) return
	const [snapshot, responses] = await Promise.all([engine.request({ method: 'evm_snapshot', params: [] }), sendBatches(engine, batches)])
	const failure = responses.find((r) => r.error !== undefined || r.result === false)
	if (failure === undefined) return
	await engine.request({ method: 'evm_revert', params: [snapshot] })
	throw new SystemError('INSTALL_FAILED', `The node rejected a state update: ${JSON.stringify(failure.error ?? failure)}`)
}
