import { pad, toHex } from 'viem'
import { findErc20BalanceSlot } from './findErc20BalanceSlot.js'
import { readErc20Balance } from './readErc20Balance.js'
import { solidityMappingSlot } from './solidityMappingSlot.js'
import { withStorageRollback } from './withStorageRollback.js'

/**
 * Set an account's native balance.
 * @overload
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./DealParams.js').NativeDealParams} params
 * @returns {Promise<import('@tevm/node').JsonValue>} The `anvil_setBalance` result.
 */
/**
 * Set an ERC-20 balance without updating total supply. Prove its full word with call overrides.
 * Packed balances are unsupported even with an explicit slot.
 * If the backend rejects overrides, snapshot probing requires exclusive use of the client and node
 * throughout `tevmDeal`. Serialize writes to the affected slot through verification.
 * @overload
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./DealParams.js').Erc20DealParams} params
 * @returns {Promise<import('./DealParams.js').Erc20DealResult>} The new balance and verified storage key.
 * @throws {Error} If slot proof or write verification fails. An AggregateError includes any restoration failure.
 */
/**
 * Set the native balance or the ERC-20 balance selected by `erc20`.
 * @overload
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./DealParams.js').DealParams} params
 * @returns {Promise<import('@tevm/node').JsonValue | import('./DealParams.js').Erc20DealResult>} Native RPC result or ERC-20 balance and slot.
 */
/**
 * @param {import('./TevmActions.js').RpcClient} client
 * @param {import('./DealParams.js').DealParams} params
 * @returns {Promise<import('@tevm/node').JsonValue | import('./DealParams.js').Erc20DealResult>}
 */
export async function tevmDeal(client, params) {
	const { address, amount } = params
	if (params.erc20 === undefined)
		return client.request({ method: 'anvil_setBalance', params: [address, toHex(amount)] })
	const { erc20, slot: requested } = params
	const word = toHex(amount, { size: 32 })
	const explicit =
		typeof requested === 'string'
			? pad(requested)
			: requested === undefined
				? undefined
				: solidityMappingSlot(address, BigInt(requested))
	const slot = await findErc20BalanceSlot(client, { erc20, address }, explicit)
	await withStorageRollback(client, erc20, slot, async (write) => {
		await write(word)
		const balance = await readErc20Balance(client, erc20, address)
		if (balance !== amount)
			throw new Error(`balanceOf(${address}) on ${erc20} is ${balance} after writing ${amount} to slot ${slot}`)
	})
	return { address, erc20, amount, slot }
}
