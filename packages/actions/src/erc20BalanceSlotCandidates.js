import { concat, encodeAbiParameters, keccak256, pad } from 'viem'
import { solidityMappingSlot } from './solidityMappingSlot.js'

/** OpenZeppelin v5 upgradeable `ERC20Storage` ERC-7201 location; balances are its first member. */
const openZeppelinErc20Storage = '0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00'
/** Solady ERC20 `_BALANCE_SLOT_SEED`. */
const soladyBalanceSeed = '0x87a211a2'
const probedMappingSlots = 21

/**
 * Prioritize access-list keys, then try Solidity and Vyper slots 0–20, Solady, and OpenZeppelin v5.
 * @param {import('viem').Address} holder
 * @param {readonly import('viem').Hex[]} accessListKeys
 * @returns {import('viem').Hex[]}
 */
export function erc20BalanceSlotCandidates(holder, accessListKeys) {
	/** @type {import('viem').Hex[]} */
	const candidates = [...accessListKeys]
	for (let slot = 0n; slot < probedMappingSlots; slot++) {
		candidates.push(solidityMappingSlot(holder, slot))
		candidates.push(keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }], [slot, holder])))
	}
	candidates.push(keccak256(concat([holder, pad(soladyBalanceSeed, { size: 12 })])))
	candidates.push(solidityMappingSlot(holder, openZeppelinErc20Storage))
	return /** @type {import('viem').Hex[]} */ ([...new Set(candidates.map((key) => pad(key).toLowerCase()))])
}
