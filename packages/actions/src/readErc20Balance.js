import { concat, pad } from 'viem'

/**
 * Read `balanceOf(holder)` from an ERC-20 token at the latest block.
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('viem').Address} erc20 Token contract.
 * @param {import('viem').Address} holder
 * @param {Record<import('viem').Hex, import('viem').Hex>} [stateDiff]
 * @returns {Promise<bigint>}
 */
export async function readErc20Balance(client, erc20, holder, stateDiff) {
	const data = await client.request({
		method: 'eth_call',
		params: [
			{ to: erc20, data: concat(['0x70a08231', pad(holder)]) },
			'latest',
			...(stateDiff ? [{ [erc20]: { stateDiff } }] : []),
		],
	})
	if (typeof data !== 'string' || !/^0x[0-9a-f]{64}(?:[0-9a-f]{2})*$/i.test(data))
		throw new Error(`balanceOf on ${erc20} returned ${data}, not a uint256`)
	return BigInt(data.slice(0, 66))
}
