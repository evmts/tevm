import { z } from 'zod'

const handle = z.string().uuid().describe('Session handle returned by evm_create_session or evm_fork_chain')
const address = z
	.string()
	.regex(/^0x[0-9a-fA-F]{40}$/)
	.describe('20-byte EVM address')
const bytes32 = z
	.string()
	.regex(/^0x[0-9a-fA-F]{64}$/, 'Expected a 32-byte 0x-prefixed hex hash')
	.describe('32-byte 0x-prefixed hexadecimal hash')
const hex = z
	.string()
	.regex(/^0x(?:[0-9a-fA-F]{2})*$/)
	.describe('0x-prefixed, even-length hexadecimal bytes')
const storageWord = z
	.string()
	.regex(/^0x(?:[0-9a-fA-F]{2}){1,32}$/, 'Expected 1 to 32 bytes of hexadecimal storage data')
const maxUint256 = 2n ** 256n - 1n
const quantity = z
	.string()
	.max(78, 'Expected a uint256 (at most 2^256 - 1)')
	.regex(/^(0|[1-9][0-9]*)$/)
	.refine((value) => BigInt(value) <= maxUint256, 'Expected a uint256 (at most 2^256 - 1)')
	.describe('Non-negative base-10 uint256 encoded as a string')
const abi = z.array(z.record(z.string(), z.unknown())).min(1).describe('JSON ABI array')
const jsonArgs = z.array(z.unknown()).default([])

/**
 * Returns whether the first parameter list closes and only whitespace-separated text follows it.
 *
 * @param {string} value - Function signature.
 */
const closesParameterList = (value) => {
	let depth = 0
	for (let index = value.indexOf('('); index >= 0 && index < value.length; index++) {
		if (value[index] === '(') depth++
		else if (value[index] === ')' && --depth === 0) return /^(?:\s|$)/.test(value.slice(index + 1))
	}
	return false
}
const signatureMessage = 'Signature must name a function and its parameter list, for example "balanceOf(address)"'
const signature = z
	.string()
	.regex(/^(?:function\s+)?[A-Za-z_$][A-Za-z0-9_$]*\s*\(/, { message: signatureMessage, abort: true })
	.refine(closesParameterList, signatureMessage)
	.describe('Human-readable function signature, for example "balanceOf(address) view returns (uint256)"')

/**
 * Shared Zod building blocks for MCP tool input schemas.
 *
 * @example
 * ```js
 * import { schemaPrimitives } from './schemaPrimitives.js'
 *
 * schemaPrimitives.address.parse('0x0000000000000000000000000000000000000001')
 * ```
 */
export const schemaPrimitives = {
	handle,
	address,
	bytes32,
	hex,
	storageWord,
	quantity,
	abi,
	jsonArgs,
	signature,
	/** Fields shared by tools that call a contract function. */
	contractTarget: {
		session: handle,
		address,
		abi: abi.optional(),
		signature: signature.optional(),
		functionName: z.string().min(1).optional(),
		args: jsonArgs,
		from: address.optional(),
		value: quantity.optional(),
		gasLimit: quantity.optional(),
	},
}
