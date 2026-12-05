import { encodeAbiParameters, keccak256, pad, toHex } from 'viem'

/**
 * Hash a Solidity `mapping(address => uint256)` key: `keccak256(abi.encode(holder, slot))`.
 * @param {import('viem').Address} holder
 * @param {import('viem').Hex | bigint} slot Mapping base slot as a number or 32-byte word.
 * @returns {import('viem').Hex}
 */
export const solidityMappingSlot = (holder, slot) =>
	keccak256(
		encodeAbiParameters(
			[{ type: 'address' }, { type: 'bytes32' }],
			[holder, typeof slot === 'bigint' ? toHex(slot, { size: 32 }) : pad(slot)],
		),
	)
