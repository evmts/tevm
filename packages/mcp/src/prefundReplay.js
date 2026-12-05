import { toHex } from 'viem'
import { rpc } from './rpc.js'

/**
 * Adds `delta` wei to an account's balance.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {string} address - Account to adjust.
 * @param {bigint} delta - Wei to add; negative values subtract.
 * @returns {Promise<void>} Resolves after the balance is written.
 */
const adjustBalance = async (client, address, delta) => {
	if (delta === 0n) return
	const balance = BigInt(/** @type {string} */ (await rpc(client, 'eth_getBalance', [address, 'latest'])))
	await rpc(client, 'anvil_setBalance', [address, toHex(balance + delta)])
}

/**
 * Makes a replayed transaction fee-free, like `eth_call` and `debug_traceCall`.
 * It credits the sender `gas * gasPrice` before sending, so senders without ETH can be replayed.
 * After mining, `settle` takes back the credit, refunds the fee actually paid, and removes the priority fee
 * credited to the block's coinbase. Balances then change only through value transfers and contract effects.
 * Call it only inside a snapshot that is reverted afterward.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {`0x${string}`} from - Sender of the replayed transaction.
 * @param {string} gas - Hex gas limit of the replayed transaction.
 * @returns {Promise<{gasPrice: `0x${string}`, settle: (receipt: {gasUsed: string, blockNumber: string, effectiveGasPrice?: string}) => Promise<void>}>}
 *   The legacy gas price to send with, and the settlement step to run on the mined receipt.
 *
 * @example
 * ```js
 * import { prefundReplay } from './prefundReplay.js'
 *
 * const fees = await prefundReplay(client, from, gas)
 * const hash = await rpc(client, 'eth_sendTransaction', [{ from, to, gas, gasPrice: fees.gasPrice }])
 * await rpc(client, 'evm_mine')
 * await fees.settle(await rpc(client, 'eth_getTransactionReceipt', [hash]))
 * ```
 */
export const prefundReplay = async (client, from, gas) => {
	const gasPrice = BigInt(/** @type {string} */ (await rpc(client, 'eth_gasPrice')))
	const credit = BigInt(gas) * gasPrice
	await adjustBalance(client, from, credit)
	return {
		gasPrice: toHex(gasPrice),
		settle: async (receipt) => {
			const used = BigInt(receipt.gasUsed)
			const price = receipt.effectiveGasPrice ? BigInt(receipt.effectiveGasPrice) : gasPrice
			await adjustBalance(client, from, used * price - credit)
			const block = /** @type {{miner: string, baseFeePerGas?: string}} */ (
				await rpc(client, 'eth_getBlockByNumber', [receipt.blockNumber, false])
			)
			const baseFee = block.baseFeePerGas ? BigInt(block.baseFeePerGas) : 0n
			await adjustBalance(client, block.miner, -(used * (price - baseFee)))
		},
	}
}
