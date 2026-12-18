import { InvalidBytecodeError, InvalidParamsError } from '@tevm/errors'
import { describe, expect, it } from 'vitest'
import { createContract } from './createContract.js'

describe('@tevm/contract hardening contracts', () => {
	it('handles prototype-colliding ABI names (__proto__, constructor, toString) without polluting prototypes', () => {
		const contract = createContract({
			name: 'ProtoCollision',
			abi: [
				{
					type: 'function',
					name: '__proto__',
					stateMutability: 'view',
					inputs: [{ name: 'x', type: 'uint256' }],
					outputs: [{ name: '', type: 'uint256' }],
				},
				{
					type: 'function',
					name: 'toString',
					stateMutability: 'nonpayable',
					inputs: [],
					outputs: [],
				},
				{
					type: 'event',
					name: '__proto__',
					inputs: [{ name: 'val', type: 'uint256', indexed: false }],
				},
				{
					type: 'event',
					name: 'constructor',
					inputs: [{ name: 'sender', type: 'address', indexed: true }],
				},
			] as const,
			address: '0x1111111111111111111111111111111111111111',
		})

		expect(Object.getPrototypeOf(contract.read)).toBeNull()
		expect(Object.getPrototypeOf(contract.write)).toBeNull()
		expect(Object.getPrototypeOf(contract.events)).toBeNull()

		const protoRead = Object.getOwnPropertyDescriptor(contract.read, '__proto__')?.value as (
			x: bigint,
		) => Record<string, unknown>
		expect(typeof protoRead).toBe('function')
		const readResult = protoRead(7n)
		expect(readResult['functionName']).toBe('__proto__')
		expect(readResult['args']).toEqual([7n])

		const toStringWrite = Object.getOwnPropertyDescriptor(contract.write, 'toString')?.value as () => Record<
			string,
			unknown
		>
		expect(typeof toStringWrite).toBe('function')
		expect(toStringWrite()['functionName']).toBe('toString')

		const protoEvent = Object.getOwnPropertyDescriptor(contract.events, '__proto__')?.value as (
			params: Record<string, unknown>,
		) => Record<string, unknown>
		expect(typeof protoEvent).toBe('function')
		expect(protoEvent({})['eventName']).toBe('__proto__')
	})

	it('groups overloaded functions and events while sharing custom errors across action creators', () => {
		const contract = createContract({
			name: 'Overloaded',
			abi: [
				{
					type: 'function',
					name: 'transfer',
					stateMutability: 'nonpayable',
					inputs: [
						{ name: 'to', type: 'address' },
						{ name: 'amount', type: 'uint256' },
					],
					outputs: [{ name: '', type: 'bool' }],
				},
				{
					type: 'function',
					name: 'transfer',
					stateMutability: 'nonpayable',
					inputs: [
						{ name: 'to', type: 'address' },
						{ name: 'amount', type: 'uint256' },
						{ name: 'data', type: 'bytes' },
					],
					outputs: [{ name: '', type: 'bool' }],
				},
				{
					type: 'event',
					name: 'Updated',
					inputs: [{ name: 'a', type: 'uint256', indexed: true }],
				},
				{
					type: 'event',
					name: 'Updated',
					inputs: [
						{ name: 'a', type: 'uint256', indexed: true },
						{ name: 'b', type: 'address', indexed: false },
					],
				},
				{
					type: 'error',
					name: 'Unauthorized',
					inputs: [{ name: 'caller', type: 'address' }],
				},
			] as const,
			address: '0x2222222222222222222222222222222222222222',
		})

		const writeAction = contract.write.transfer('0x3333333333333333333333333333333333333333', 100n)
		expect(writeAction.abi).toHaveLength(3)
		expect(Object.isFrozen(writeAction.abi)).toBe(true)
		expect(writeAction.abi.some((entry) => entry.type === 'error' && entry.name === 'Unauthorized')).toBe(true)
		expect(writeAction.humanReadableAbi).toHaveLength(2)

		const eventFilter = contract.events.Updated({ fromBlock: 'latest' })
		expect(eventFilter.abi).toHaveLength(2)
		expect(Object.isFrozen(eventFilter.abi)).toBe(true)
		expect(eventFilter.eventName).toBe('Updated')
		expect(eventFilter.fromBlock).toBe('latest')
	})

	it('throws InvalidBytecodeError when calling deploy() on a contract without bytecode', () => {
		const contract = createContract({
			name: 'NoBytecode',
			humanReadableAbi: ['function ping() view returns (bool)'],
		})
		expect(() => contract.deploy()).toThrow(InvalidBytecodeError)
	})

	it('throws InvalidParamsError when neither abi nor humanReadableAbi is provided', () => {
		expect(() => createContract({ name: 'MissingAbi' } as never)).toThrow(InvalidParamsError)
	})

	it('prevents event filter params from clobbering core contract fields and omits undefined address', () => {
		const contract = createContract({
			name: 'NoAddressEvents',
			humanReadableAbi: ['event Ping(uint256 indexed id)'] as const,
		})
		const filter = contract.events.Ping({
			eventName: 'Spoofed',
			abi: [],
			fromBlock: 10n,
		} as never)
		expect(filter.eventName).toBe('Ping')
		expect(filter.abi).toHaveLength(1)
		expect(filter.fromBlock).toBe(10n)
		expect('address' in filter).toBe(false)
	})

	it('preserves immutable originals across withAddress() and withCode() and checksums addresses', () => {
		const base = createContract({
			name: 'ImmutableBase',
			humanReadableAbi: ['function value() view returns (uint256)'] as const,
			bytecode: '0x6000',
		})
		const withLowerAddr = base.withAddress('0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266')
		expect(withLowerAddr.address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
		expect(base.address).toBeUndefined()

		const withCode = withLowerAddr.withCode('0x6001')
		expect(withCode.code).toBe('0x6001')
		expect(withCode.address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
		expect(withLowerAddr.code).toBeUndefined()

		const readCall = withCode.read.value()
		expect(readCall.to).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
		expect(readCall.address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
		expect(readCall.code).toBe('0x6001')
		expect('args' in readCall).toBe(false)
	})
})
