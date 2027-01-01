import { formatAbi } from '@tevm/utils'
import fc from 'fast-check'
import { type Abi, concatHex, encodeAbiParameters, encodeDeployData, getAddress, type Hex, toHex } from 'viem'
import { expect, it } from 'vitest'
import { createContract } from './createContract.js'

const inputs = [
	{ name: 'owner', type: 'address' },
	{
		name: 'config',
		type: 'tuple',
		components: [
			{ name: 'limit', type: 'uint256' },
			{ name: 'label', type: 'string' },
		],
	},
	{ name: 'payloads', type: 'bytes[]' },
] as const
const abi = [{ type: 'constructor', stateMutability: 'nonpayable', inputs }] as const satisfies Abi
const bytecode = '0x60006000f3' as const

it('fuzzes deployment arguments against independent ABI parameter encoding through both ABI representations', () => {
	fc.assert(
		fc.property(
			fc.uint8Array({ minLength: 20, maxLength: 20 }),
			fc.bigInt({ min: 0n, max: (1n << 256n) - 1n }),
			fc.string({ maxLength: 64 }),
			fc.array(fc.uint8Array({ maxLength: 64 }), { maxLength: 5 }),
			(addressBytes, limit, label, payloadBytes) => {
				const owner = getAddress(toHex(addressBytes))
				const payloads = payloadBytes.map((value) => toHex(value))
				const args = [owner, { limit, label }, payloads] as const
				const expected = concatHex([bytecode, encodeAbiParameters(inputs, args)])
				for (const contract of [
					createContract({ abi, bytecode }),
					createContract({ humanReadableAbi: formatAbi(abi), bytecode }),
				]) {
					const action = contract.deploy(...args)
					expect(encodeDeployData(action)).toBe(expected)
					expect(action.args).toEqual(args)
					expect(action.bytecode).toBe(bytecode)
					const clone = contract.withAddress(owner).withCode('0x')
					expect(encodeDeployData(clone.deploy(...args))).toBe(expected)
					expect(contract.address).toBeUndefined()
					expect(contract.code).toBeUndefined()
					// Clones carry call metadata; creation payloads retain only deployment data.
					expect(Object.keys(clone.deploy(...args)).sort()).toEqual(['abi', 'args', 'bytecode'])
				}
			},
		),
		{ seed: 0x1296682, numRuns: 256 },
	)
})

it('omits empty constructor args and gives JSON ABI precedence over conflicting human ABI', () => {
	const params = {
		abi: [{ type: 'function', name: 'actual', stateMutability: 'view', inputs: [], outputs: [] }] as const,
		bytecode,
	}
	// JavaScript callers may provide both fields even though the public type is exclusive.
	Object.assign(params, { humanReadableAbi: ['function stale()'] })
	const contract = createContract(params)
	expect(Object.keys(contract.read)).toEqual(['actual'])
	expect(Object.keys(contract.write)).toEqual([])
	expect(contract.humanReadableAbi).toEqual(['function actual() view'])
	expect(contract.deploy()).toEqual({ abi: contract.abi, bytecode })
	expect(Object.hasOwn(contract.deploy(), 'args')).toBe(false)
	expect(encodeDeployData(contract.deploy())).toBe(bytecode as Hex)
})
