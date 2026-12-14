/**
 * Read a transaction receipt, mining once on manual-mining nodes. The caller decides
 * whether a reverted receipt is an error or a simulation result.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Hex} txHash
 * @returns {Promise<NonNullable<import('@tevm/node').JsonValue>>}
 */
export async function getMinedReceipt(client, txHash) {
	let receipt = await client.request({ method: 'eth_getTransactionReceipt', params: [txHash] })
	if (receipt === null) {
		await client.request({ method: 'evm_mine' })
		receipt = await client.request({ method: 'eth_getTransactionReceipt', params: [txHash] })
	}
	if (receipt === null) throw Object.assign(new Error(`Transaction ${txHash} was not mined`), { txHash })
	return receipt
}
