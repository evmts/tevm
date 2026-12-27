import { InvalidBytecodeError, InvalidParamsError } from '@tevm/errors'
import fc from 'fast-check'
import {
	type Abi,
	type Address,
	concatHex,
	decodeErrorResult,
	encodeAbiParameters,
	encodeErrorResult,
	encodeFunctionData,
	getAddress,
	type Hex,
	parseAbi,
	toFunctionSelector,
} from 'viem'
import { describe, expect, it } from 'vitest'
import { createContract } from './createContract.js'

type Action = {
	humanReadableAbi: readonly string[]
	abi: Abi
	functionName: string
	args?: unknown[]
	address?: Address
	to?: Address
	code?: Hex
}
type Creator = ((...args: unknown[]) => Action) & Action
const abi = parseAbi([
	'function lookup(uint256 id) view returns (uint256)',
	'function lookup(address owner) view returns (uint256)',
	'function lookup(uint256 id, bytes memo) payable',
	'function lookup(bytes32 key) pure returns (bytes32)',
	'function commit(uint256 id)',
	'error Denied(address caller, uint256 id)',
	'event Changed(uint256 indexed id)',
])
const lower = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266' as const

describe('historical contract action boundaries', () => {
	it('dispatches same-name overloads by mutability and preserves decodable custom errors', () => {
		const contract = createContract({ abi, address: lower })
		const read = contract.read.lookup as unknown as Creator
		const write = contract.write.lookup as unknown as Creator
		expect(read.abi.map((entry) => entry.type === 'function' && entry.stateMutability)).toEqual([
			'view',
			'view',
			'pure',
		])
		expect(write.abi.map((entry) => entry.type === 'function' && entry.stateMutability)).toEqual(['payable'])
		const key = `0x${'ab'.repeat(32)}` as Hex
		for (const [arg, signature, payload] of [
			[7n, 'lookup(uint256)', encodeAbiParameters([{ type: 'uint256' }], [7n])],
			[getAddress(lower), 'lookup(address)', encodeAbiParameters([{ type: 'address' }], [getAddress(lower)])],
			[key, 'lookup(bytes32)', encodeAbiParameters([{ type: 'bytes32' }], [key])],
		] as const) {
			const action = read(arg)
			expect(encodeFunctionData(action)).toBe(concatHex([toFunctionSelector(signature), payload]))
			expect(action.abi.filter((entry) => entry.type === 'error')).toEqual(
				abi.filter((entry) => entry.type === 'error'),
			)
			const data = encodeErrorResult({ abi, errorName: 'Denied', args: [getAddress(lower), 7n] })
			expect(decodeErrorResult({ abi: action.abi, data })).toMatchObject({
				errorName: 'Denied',
				args: [getAddress(lower), 7n],
			})
			// Negative control: losing custom errors makes the exact same revert undecodable.
			expect(() => decodeErrorResult({ abi: read.abi, data })).toThrow()
		}
		expect(encodeFunctionData(write(7n, '0x1234'))).toBe(
			concatHex([
				toFunctionSelector('lookup(uint256,bytes)'),
				encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [7n, '0x1234']),
			]),
		)
		expect(Object.keys(contract.write)).toEqual(['lookup', 'commit'])
	})

	it('fuzzes clone order, independent arguments and zero-valued optional metadata', () => {
		fc.assert(
			fc.property(
				fc.uint8Array({ minLength: 20, maxLength: 20 }),
				fc.uint8Array({ maxLength: 32 }),
				fc.bigInt({ min: 0n, max: (1n << 256n) - 1n }),
				(bytes, codeBytes, value) => {
					const address = getAddress(`0x${Buffer.from(bytes).toString('hex')}`)
					const code = `0x${Buffer.from(codeBytes).toString('hex')}` as Hex
					const base = createContract({ abi, bytecode: '0x6000', deployedBytecode: '0x' })
					const left = base.withAddress(address).withCode(code)
					const right = base.withCode(code).withAddress(address)
					const leftRead = left.read.lookup as unknown as Creator
					const rightRead = right.read.lookup as unknown as Creator
					expect(leftRead(value)).toEqual(rightRead(value))
					expect(leftRead(value)).toMatchObject({ args: [value], address, to: address, code })
					const first = leftRead(value)
					first.args?.push('local mutation')
					expect(leftRead(value).args).toEqual([value])
					expect(leftRead().args).toBeUndefined()
					expect(Object.hasOwn(leftRead(), 'args')).toBe(false)
					expect(base.address).toBeUndefined()
					expect(base.code).toBeUndefined()
					expect(left.deploy()).toEqual(base.deploy())
					expect(left.abi).toBe(base.abi)
					expect(left.humanReadableAbi).toBe(base.humanReadableAbi)
					expect(Object.hasOwn(leftRead(), 'code')).toBe(true)
				},
			),
			{ seed: 0x682828, numRuns: 256 },
		)
	})

	it('retains structured diagnostic class, exact code and docs path at both failure boundaries', () => {
		for (const [operation, Class, message] of [
			[() => createContract({} as never), InvalidParamsError, 'Must provide either humanReadableAbi or abi'],
			[
				() => createContract({ humanReadableAbi: ['function ping() view'] as const }).deploy(),
				InvalidBytecodeError,
				'Bytecode is required to generate deploy data',
			],
		] as const) {
			let caught: unknown
			try {
				operation()
			} catch (error) {
				caught = error
			}
			expect(caught).toBeInstanceOf(Class)
			expect(caught).toMatchObject({ code: -32602, docsPath: '/learn/contracts/', shortMessage: message })
			expect(String(caught)).toContain('https://tevm.sh/learn/contracts/')
			const wire = JSON.parse(JSON.stringify(caught))
			expect(wire.code).toBe(-32602)
		}
	})

	it('guards event identity while preserving real range and topic filters across bound clones', () => {
		const contract = createContract({ abi, bytecode: '0x6000', deployedBytecode: '0x6001' }).withAddress(lower)
		const action = contract.events.Changed({
			address: '0x0000000000000000000000000000000000000000',
			abi: [],
			humanReadableAbi: [],
			eventName: 'Forged',
			args: { id: 0n },
			fromBlock: 0n,
			toBlock: 12n,
			strict: true,
		} as never)
		expect(action).toMatchObject({
			address: getAddress(lower),
			eventName: 'Changed',
			args: { id: 0n },
			fromBlock: 0n,
			toBlock: 12n,
			strict: true,
			bytecode: '0x6000',
			deployedBytecode: '0x6001',
		})
		expect(action.abi).toEqual(abi.filter((entry) => entry.type === 'event'))
		expect(action).toHaveProperty('humanReadableAbi', ['event Changed(uint256 indexed id)'])
	})

	it('keeps ABI construction off the repeated invocation path and isolates returned payloads', () => {
		const contract = createContract({ abi, address: lower })
		const creator = contract.read.lookup as unknown as Creator
		const first = creator(0n)
		for (let i = 0; i < 20_000; i++) {
			const action = creator(BigInt(i))
			expect(action.abi).toBe(first.abi)
			expect(action.humanReadableAbi).toBe(first.humanReadableAbi)
			expect(action.args).toEqual([BigInt(i)])
			expect(action).not.toBe(first)
		}
		// Structural identity assertions detect per-call ABI rebuilding deterministically.
		expect(Object.isFrozen(first.abi)).toBe(true)
	})
})
