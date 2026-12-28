import { toHex } from 'viem'
import { rpc } from './rpc.js'

const MAX_UINT256 = (1n << 256n) - 1n

/**
 * Adds `delta` wei to an account's balance, clamping to `[0, 2^256 - 1]` so settlement can never
 * underflow or overflow `toHex`.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {string} address - Account to adjust.
 * @param {bigint} delta - Wei to add; negative values subtract.
 * @returns {Promise<bigint>} The amount actually applied after clamping.
 */
const adjustBalance = async (client, address, delta) => {
	if (delta === 0n) return 0n
	const balance = BigInt(/** @type {string} */ (await rpc(client, 'eth_getBalance', [address, 'latest'])))
	const next = balance + delta
	const clamped = next < 0n ? 0n : next > MAX_UINT256 ? MAX_UINT256 : next
	await rpc(client, 'anvil_setBalance', [address, toHex(clamped)])
	return clamped - balance
}

/**
 * Makes a replayed transaction fee-free, like `eth_call` and `debug_traceCall`.
 * Credits the sender `gas * gasPrice` before sending (choosing `max(eth_gasPrice, nextBaseFee * 2)`
 * so EIP-1559 blocks always mine the transaction), then settles sender and coinbase balances after
 * mining with safe `[0, 2^256 - 1]` clamping. Call only inside a snapshot that is reverted afterward.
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
	const [rawGasPrice, latest] = await Promise.all([
		rpc(client, 'eth_gasPrice'),
		rpc(client, 'eth_getBlockByNumber', ['latest', false]).catch(() => null),
	])
	const quoted = BigInt(/** @type {string} */ (rawGasPrice))
	const baseFee =
		latest && typeof latest === 'object' && 'baseFeePerGas' in latest && typeof latest.baseFeePerGas === 'string'
			? BigInt(latest.baseFeePerGas)
			: 0n
	const gasPrice = quoted >= baseFee * 2n ? quoted : baseFee * 2n
	// Only recover what fit in the sender's balance before the replay.
	const credit = await adjustBalance(client, from, BigInt(gas) * gasPrice)
	return {
		gasPrice: toHex(gasPrice),
		settle: async (receipt) => {
			const used = BigInt(receipt.gasUsed)
			const price = receipt.effectiveGasPrice ? BigInt(receipt.effectiveGasPrice) : gasPrice
			await adjustBalance(client, from, used * price - credit)
			const block = /** @type {{miner: string, baseFeePerGas?: string}} */ (
				await rpc(client, 'eth_getBlockByNumber', [receipt.blockNumber, false])
			)
			const minedBaseFee = block.baseFeePerGas ? BigInt(block.baseFeePerGas) : 0n
			await adjustBalance(client, block.miner, -(used * (price - minedBaseFee)))
		},
	}
}
