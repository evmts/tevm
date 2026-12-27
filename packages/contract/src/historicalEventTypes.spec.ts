import type { GetEventArgs, ParseAbi } from '@tevm/utils'
import { expect, expectTypeOf, it } from 'vitest'
import type { Contract } from './Contract.js'
import { createContract } from './createContract.js'
import type { MaybeExtractEventArgsFromAbi } from './event/EventActionCreator.js'

const humanReadableAbi = ['event Transfer(address indexed from, address indexed to, uint256 value)'] as const
type Abi = ParseAbi<typeof humanReadableAbi>
type Args = MaybeExtractEventArgsFromAbi<Abi, 'Transfer'>
// Exact removed Exclude operand from 225e00e11e0d0ec8d78e16e51d0ce111039d74c7.
// The old exclusion erased both record and tuple-shaped event arguments.
type Before = Exclude<GetEventArgs<Abi, 'Transfer'>, readonly unknown[] | Record<string, unknown>>
type Bound = Contract<
	'Token',
	typeof humanReadableAbi,
	'0x0000000000000000000000000000000000000001',
	'0x6000',
	'0x6001'
>

it('225e00e11e0d0ec8d78e16e51d0ce111039d74c7 retains event argument types and orders metadata generics', () => {
	expectTypeOf<Before>().toEqualTypeOf<never>()
	expectTypeOf<Args>().toEqualTypeOf<GetEventArgs<Abi, 'Transfer'>>()
	expectTypeOf<MaybeExtractEventArgsFromAbi<undefined, 'Transfer'>>().toEqualTypeOf<undefined>()
	expectTypeOf<MaybeExtractEventArgsFromAbi<Abi, undefined>>().toEqualTypeOf<undefined>()
	expectTypeOf<Bound['events']['Transfer']['address']>().toEqualTypeOf<'0x0000000000000000000000000000000000000001'>()
	expectTypeOf<Bound['events']['Transfer']['bytecode']>().toEqualTypeOf<'0x6000'>()
	expectTypeOf<Bound['events']['Transfer']['deployedBytecode']>().toEqualTypeOf<'0x6001'>()
	const contract = createContract({ humanReadableAbi, bytecode: '0x6000', deployedBytecode: '0x6001' }).withAddress(
		'0x0000000000000000000000000000000000000001',
	)
	const filter = contract.events.Transfer({ args: { from: contract.address }, fromBlock: 0n, strict: true })
	expectTypeOf(contract.events.Transfer.address).toEqualTypeOf<typeof contract.address>()
	expect(filter).toMatchObject({
		address: contract.address,
		bytecode: '0x6000',
		deployedBytecode: '0x6001',
		args: { from: contract.address },
		fromBlock: 0n,
		strict: true,
	})
})
