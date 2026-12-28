import type { Address } from '@tevm/utils'
import { expect, expectTypeOf, it } from 'vitest'
import { createContract } from './createContract.js'
import type { MaybeExtractEventArgsFromAbi } from './event/EventActionCreator.js'

const contract = createContract({
	name: 'Vault',
	humanReadableAbi: [
		'function owner() view returns (address)',
		'function withdraw(uint256 amount)',
		'event Withdrawn(address indexed to, uint256 amount)',
		'error Denied(address caller)',
	] as const,
})

it('types the custom errors that an action carries for decoding', () => {
	const read = contract.read.owner()
	const write = contract.write.withdraw(1n)
	expectTypeOf<Extract<(typeof read.abi)[number], { type: 'error' }>['name']>().toEqualTypeOf<'Denied'>()
	expectTypeOf<Extract<(typeof write.abi)[number], { type: 'error' }>['name']>().toEqualTypeOf<'Denied'>()
	for (const { abi } of [read, write]) expect(abi.map((item) => item.type)).toEqual(['function', 'error'])
})

it('types the ABI of an action creator as a read-only tuple', () => {
	expectTypeOf<typeof contract.read.owner.abi>().not.toExtend<unknown[]>()
	expectTypeOf<typeof contract.write.withdraw.abi>().not.toExtend<unknown[]>()
	expectTypeOf(contract.read.owner.abi[0].name).toEqualTypeOf<'owner'>()
	expectTypeOf(contract.write.withdraw.abi[0].name).toEqualTypeOf<'withdraw'>()
})

it('keeps named event arguments', () => {
	type Args = MaybeExtractEventArgsFromAbi<typeof contract.abi, 'Withdrawn'>
	expectTypeOf<{ to: Address }>().toExtend<Args>()
	expectTypeOf<{ to: bigint }>().not.toExtend<Args>()
})
