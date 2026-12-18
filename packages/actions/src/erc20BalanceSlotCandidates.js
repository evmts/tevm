import { concat, encodeAbiParameters, keccak256, pad } from 'viem'
import { solidityMappingSlot } from './solidityMappingSlot.js'

/** OpenZeppelin v5 upgradeable `ERC20Storage` ERC-7201 location; balances are its first member. */
const openZeppelinErc20Storage = '0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00'
/** Solady ERC20 `_BALANCE_SLOT_SEED`. */
const soladyBalanceSeed = '0x87a211a2'
const probedMappingSlots = 21

/**
 * Lazily yield deduplicated candidate balance slots: access-list keys first, then Solidity/Vyper
 * mapping slots 0–20, Solady, and OpenZeppelin v5 ERC-7201 only if earlier probes do not match.
 * @param {import('viem').Address} holder
 * @param {readonly import('viem').Hex[]} accessListKeys
 * @returns {Generator<import('viem').Hex, void, undefined>}
 */
export function* iterateErc20BalanceSlotCandidates(holder, accessListKeys) {
	/** @type {Set<string>} */
	const seen = new Set()
	/** @param {import('viem').Hex} raw @returns {import('viem').Hex | undefined} */
	const nextUnique = (raw) => {
		const normalized = /** @type {import('viem').Hex} */ (pad(raw).toLowerCase())
		if (seen.has(normalized)) return undefined
		seen.add(normalized)
		return normalized
	}
	for (const key of accessListKeys) {
		const candidate = nextUnique(key)
		if (candidate !== undefined) yield candidate
	}
	for (let slot = 0n; slot < probedMappingSlots; slot++) {
		const sol = nextUnique(solidityMappingSlot(holder, slot))
		if (sol !== undefined) yield sol
		const vyper = nextUnique(keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }], [slot, holder])))
		if (vyper !== undefined) yield vyper
	}
	const solady = nextUnique(keccak256(concat([holder, pad(soladyBalanceSeed, { size: 12 })])))
	if (solady !== undefined) yield solady
	const oz = nextUnique(solidityMappingSlot(holder, openZeppelinErc20Storage))
	if (oz !== undefined) yield oz
}

/**
 * Prioritize access-list keys, then try Solidity and Vyper slots 0–20, Solady, and OpenZeppelin v5.
 * @param {import('viem').Address} holder
 * @param {readonly import('viem').Hex[]} accessListKeys
 * @returns {import('viem').Hex[]}
 */
export function erc20BalanceSlotCandidates(holder, accessListKeys) {
	return [...iterateErc20BalanceSlotCandidates(holder, accessListKeys)]
}
