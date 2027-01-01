import fc from 'fast-check'
import {
	type Abi,
	concatHex,
	decodeErrorResult,
	encodeAbiParameters,
	encodeErrorResult,
	encodeFunctionData,
	toFunctionSelector,
} from 'viem'
import { expect, it } from 'vitest'
import { createContract } from './createContract.js'

type Action = { abi: Abi; functionName: string; args: readonly unknown[] }
type Creator = (arg: number) => Action
const names = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'then'] as const
const variants = [
	['view', 'uint8'],
	['pure', 'uint16'],
	['nonpayable', 'uint24'],
	['payable', 'uint32'],
] as const

it('fuzzes hostile-name maps, mixed mutabilities and ABI permutations against independent calldata signatures', () => {
	fc.assert(
		fc.property(
			fc.shuffledSubarray([...names], { minLength: names.length, maxLength: names.length }),
			fc.shuffledSubarray([...variants], { minLength: variants.length, maxLength: variants.length }),
			fc.integer({ min: 256, max: 65535 }),
			fc.integer({ min: 16777216, max: 4294967295 }),
			(order, mutabilities, readValue, writeValue) => {
				const methods = order.flatMap((name) =>
					mutabilities.map(
						([stateMutability, type]) =>
							({ type: 'function', name, stateMutability, inputs: [{ name: 'value', type }], outputs: [] }) as const,
					),
				)
				const events = order.map(
					(name) => ({ type: 'event', name, inputs: [{ name: 'value', type: 'uint256', indexed: true }] }) as const,
				)
				const errors = [{ type: 'error', name: 'Rejected', inputs: [{ name: 'value', type: 'uint256' }] }] as const
				const contract = createContract({ abi: [...methods, ...events, ...errors] })
				for (const map of [contract.read, contract.write, contract.events]) {
					expect(Object.getPrototypeOf(map)).toBeNull()
					expect(Object.keys(map)).toEqual(order)
				}
				for (const name of order) {
					for (const [map, value, type, allowed] of [
						[contract.read, readValue, 'uint16', ['view', 'pure']],
						[contract.write, writeValue, 'uint32', ['nonpayable', 'payable']],
					] as const) {
						const creator = Object.getOwnPropertyDescriptor(map, name)?.value as Creator
						const action = creator(value)
						const expected = concatHex([
							toFunctionSelector(`${name}(${type})`),
							encodeAbiParameters([{ type }], [value]),
						])
						expect(encodeFunctionData(action)).toBe(expected)
						expect(action.abi).toEqual([
							...methods.filter(
								(method) => method.name === name && (allowed as readonly string[]).includes(method.stateMutability),
							),
							...errors,
						])
						const revert = encodeErrorResult({ abi: errors, errorName: 'Rejected', args: [BigInt(value)] })
						expect(decodeErrorResult({ abi: action.abi, data: revert })).toMatchObject({
							errorName: 'Rejected',
							args: [BigInt(value)],
						})
					}
					const event = Object.getOwnPropertyDescriptor(contract.events, name)?.value as (params: object) => {
						abi: Abi
						eventName: string
					}
					expect(event({ eventName: 'spoof', abi: [] })).toMatchObject({
						eventName: name,
						abi: events.filter((item) => item.name === name),
					})
				}
			},
		),
		{ seed: 0x1442682, numRuns: 128 },
	)
})
