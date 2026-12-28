import { tevmDeal } from '@tevm/memory-client'
import { encodeAbiParameters, encodeFunctionData, keccak256, parseAbi } from 'viem'
import { rpc } from './rpc.js'

const balanceOfAbi = parseAbi(['function balanceOf(address) view returns (uint256)'])
const maxUint256 = 2n ** 256n - 1n
// Match the 0 through 20 range in @tevm/actions erc20BalanceSlotCandidates.
const probeSlots = 21

/**
 * Computes a mapping entry's storage key for Solidity (`keccak(key . slot)`) or Vyper (`keccak(slot . key)`).
 *
 * @param {`0x${string}`} holder - Mapping key.
 * @param {bigint} slot - Mapping base slot.
 * @param {'solidity' | 'vyper'} layout - Compiler layout.
 * @returns {`0x${string}`} Storage key.
 */
const mappingKey = (holder, slot, layout) =>
	layout === 'solidity'
		? keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [holder, slot]))
		: keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }], [slot, holder]))

/**
 * Reads `balanceOf(holder)` from a token.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {`0x${string}`} token - Token address.
 * @param {string} data - Encoded `balanceOf` calldata.
 * @returns {Promise<bigint | undefined>} The balance, or undefined when the call fails.
 */
const readBalance = async (client, token, data) => {
	try {
		const raw = /** @type {string} */ (await rpc(client, 'eth_call', [{ to: token, data }, 'latest']))
		return typeof raw === 'string' && /^0x[0-9a-f]{64}(?:[0-9a-f]{2})*$/i.test(raw)
			? BigInt(raw.slice(0, 66))
			: undefined
	} catch {
		return undefined
	}
}

/**
 * Labels how a verified storage key was discovered for MCP metadata parity.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client
 * @param {{token: `0x${string}`, holder: `0x${string}`, data: string}} target
 * @param {`0x${string}`} storageKey
 */
const describeDiscovery = async (client, { token, holder, data }, storageKey) => {
	const list = /** @type {{accessList?: Array<{address?: string, storageKeys?: string[]}>}} */ (
		await rpc(client, 'eth_createAccessList', [{ to: token, data }, 'latest']).catch(() => ({}))
	)
	const targetKey = storageKey.toLowerCase()
	const inAccessList = (list.accessList ?? []).some(
		(entry) =>
			entry?.address?.toLowerCase() === token.toLowerCase() &&
			(entry.storageKeys ?? []).some((key) => key.toLowerCase() === targetKey),
	)
	if (inAccessList) return { method: 'accessList' }
	for (let slot = 0; slot < probeSlots; slot++) {
		for (const layout of /** @type {const} */ (['solidity', 'vyper'])) {
			if (mappingKey(holder, BigInt(slot), layout).toLowerCase() === targetKey) {
				// A holder equal to the slot produces identical keys in both layouts.
				if (BigInt(holder) === BigInt(slot)) return { method: 'probe', mappingSlot: String(slot) }
				return { method: 'probe', mappingSlot: String(slot), layout }
			}
		}
	}
	return { method: 'probe' }
}

/**
 * Sets an ERC-20 balance by delegating slot proof and rollback-verified writing to `@tevm/actions`'s
 * `tevmDeal` (two-word full-256-bit `eth_call` override proof with `[FV]` storage rollback).
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {{token: `0x${string}`, holder: `0x${string}`, amount: string, slot?: string}} input - Token, holder, uint256 amount, and optional mapping slot.
 * @returns {Promise<Record<string, unknown>>} The written key, discovery method, and balances before and after.
 *
 * @example
 * ```js
 * import { dealErc20 } from './dealErc20.js'
 *
 * await dealErc20(client, { token: usdc, holder: me, amount: '1000000000' })
 * ```
 */
export const dealErc20 = async (client, input) => {
	const amount = BigInt(input.amount)
	if (amount < 0n || amount > maxUint256) throw new Error(`amount must be a uint256: ${input.amount}`)
	const data = encodeFunctionData({ abi: balanceOfAbi, functionName: 'balanceOf', args: [input.holder] })
	const previousBalance = await readBalance(client, input.token, data)
	if (previousBalance === undefined) throw new Error(`${input.token} does not answer balanceOf(address) with a uint256`)
	const rpcClient = client.transport.tevm
	if (input.slot !== undefined) {
		const slot = BigInt(input.slot)
		for (const layout of /** @type {const} */ (['solidity', 'vyper'])) {
			try {
				const dealt = await tevmDeal(rpcClient, {
					erc20: input.token,
					address: input.holder,
					amount,
					slot: mappingKey(input.holder, slot, layout),
				})
				return {
					token: input.token,
					holder: input.holder,
					storageKey: dealt.slot,
					method: 'override',
					mappingSlot: input.slot,
					...(BigInt(input.holder) === slot ? {} : { layout }),
					previousBalance,
					balance: dealt.amount,
				}
			} catch (error) {
				if (error instanceof Error && error.message.includes('does not hold the full balance')) continue
				throw error
			}
		}
		throw new Error(
			`Could not find the balance storage slot for ${input.holder} on ${input.token}. Check the slot and layout.`,
		)
	}
	try {
		const dealt = await tevmDeal(rpcClient, { erc20: input.token, address: input.holder, amount })
		const discovery = await describeDiscovery(client, { token: input.token, holder: input.holder, data }, dealt.slot)
		return {
			token: input.token,
			holder: input.holder,
			storageKey: dealt.slot,
			...discovery,
			previousBalance,
			balance: dealt.amount,
		}
	} catch (error) {
		if (error instanceof Error && error.message.includes('Could not find the balance storage slot')) {
			throw new Error(
				`Could not find the balance storage slot for ${input.holder} on ${input.token}. Pass the balances mapping slot explicitly.`,
				{ cause: error },
			)
		}
		throw error
	}
}
