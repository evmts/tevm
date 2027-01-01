import fc from 'fast-check'
import { type Abi, bytesToHex, encodeFunctionData, getAddress, parseAbi } from 'viem'
import { expect, it } from 'vitest'
import { createContract } from '../src/createContract.js'
import { archived, legacy, wrapper } from './metadataFactories.js'

const abi = parseAbi([
	'function inspect(uint256 value) view',
	'function update(uint256 value)',
	'event Change(uint256 value)',
])
const methods = abi.filter((item) => item.type === 'function')
const bytes = fc.uint8Array({ maxLength: 32 }).map((value) => bytesToHex(value))
const amount = fc.bigInt({ min: 0n, max: (1n << 256n) - 1n })

it('da8dec29 preserves supplied creation bytes on all three creator and payload pairs', () => {
	fc.assert(
		fc.property(bytes, amount, (bytecode, value) => {
			for (const stage of ['old', 'fixed'] as const) {
				const { read, write, event } = archived[stage]
				const inspect = read({ methods, bytecode })['inspect']!
				const update = write({ methods, bytecode })['update']!
				const change = event({ abi, bytecode })['Change']!
				for (const obj of [inspect, inspect(value), update, update(value), change, change({ fromBlock: 0n })]) {
					expect(Object.hasOwn(obj, 'bytecode')).toBe(stage === 'fixed')
					expect(obj.bytecode).toBe(stage === 'fixed' ? bytecode : undefined)
				}
			}
			// Creation bytes now live on deployment and events. Calling code is
			// explicitly supplied via code, never inferred from creation bytes.
			const contract = createContract({ abi, bytecode })
			expect(contract.deploy().bytecode).toBe(bytecode)
			expect(contract.events.Change.bytecode).toBe(bytecode)
			expect(contract.events.Change({ fromBlock: 0n })).toMatchObject({ bytecode, fromBlock: 0n })
			for (const call of [contract.read.inspect(value), contract.write.update(value)]) {
				expect(call).not.toHaveProperty('code')
				expect(call).not.toHaveProperty('bytecode')
			}
		}),
		{ seed: 682, numRuns: 128 },
	)
})

it('f2d4ac43 omits absent metadata instead of spreading undefined values', () => {
	for (const [kind, name] of [
		['read', 'inspect'],
		['write', 'update'],
	] as const) {
		const before = legacy.old[kind]({ methods })[name]!(0n)
		const after = legacy.fixed[kind]({ methods })[name]!(0n)
		for (const key of ['bytecode', 'deployedBytecode']) expect(Object.hasOwn(before, key)).toBe(true)
		for (const key of ['address', 'to', 'bytecode', 'deployedBytecode', 'code'])
			expect(Object.hasOwn(after, key)).toBe(false)
		expect(after.args).toEqual([0n])
	}
})

it('f2d4ac43 carries runtime bytes separately from creation bytes on both action paths', () => {
	const addresses = fc.uint8Array({ minLength: 20, maxLength: 20 }).map((bytes) => getAddress(bytesToHex(bytes)))
	fc.assert(
		fc.property(bytes, bytes, addresses, amount, (bytecode, deployedBytecode, address, value) => {
			const params = { methods, bytecode, deployedBytecode, address }
			const current = createContract({ abi, bytecode, deployedBytecode, address }).withCode(deployedBytecode)
			for (const [kind, name, action] of [
				['read', 'inspect', current.read.inspect(value)],
				['write', 'update', current.write.update(value)],
			] as const) {
				const old = legacy.old[kind](params)[name]!(value)
				const fixed = legacy.fixed[kind](params)[name]!(value)
				expect(old).not.toHaveProperty('code')
				if (kind === 'read') expect(old).not.toHaveProperty('address')
				expect(fixed).toMatchObject({
					bytecode,
					deployedBytecode,
					code: deployedBytecode,
					address,
					to: address,
					args: [value],
				})
				expect(action).toMatchObject({ code: fixed.code, address: fixed.address, to: fixed.to, args: fixed.args })
				expect(encodeFunctionData({ ...action, abi: action.abi as Abi })).toBe(encodeFunctionData(fixed))
			}
		}),
		{ seed: 1210, numRuns: 128 },
	)
})

it('3af18276 added runtime bytes to leaf factories, 31c5f265 finally passed them through the wrapper', () => {
	const humanReadableAbi = [
		'function inspect(uint256 value) view',
		'function update(uint256 value)',
		'event Change(uint256 value)',
	]
	fc.assert(
		fc.property(bytes, bytes, amount, (bytecode, deployedBytecode, value) => {
			const params = { name: 'Archive', humanReadableAbi, bytecode, deployedBytecode }
			const old = wrapper.old(params)
			const fixed = wrapper.fixed(params)
			expect(old.deployedBytecode).toBe(deployedBytecode)
			const direct = (factories: typeof archived.fixed) => ({
				read: factories.read({ methods, ...params }),
				write: factories.write({ methods, ...params }),
				events: factories.event({ abi, ...params }),
			})
			const before = direct(archived.fixed)
			const after = direct(archived.runtime)
			for (const [source, expected] of [
				[before, undefined],
				[after, deployedBytecode],
				[old, undefined],
				[fixed, deployedBytecode],
			] as const) {
				const inspect = source.read['inspect']!
				const update = source.write['update']!
				const event = source.events['Change']!
				for (const obj of [inspect, inspect(value), update, update(value), event, event({})]) {
					expect(obj.bytecode).toBe(bytecode)
					expect(obj.deployedBytecode).toBe(expected)
				}
			}
			const current = createContract({ abi, bytecode, deployedBytecode })
			expect(current.events.Change({}).deployedBytecode).toBe(deployedBytecode)
			expect(current.withCode(deployedBytecode).read.inspect(value).code).toBe(deployedBytecode)
		}),
		{ seed: 692, numRuns: 128 },
	)
})

it('a809ad26 keeps optional destination keys paired on creators and calls', () => {
	const addresses = fc.uint8Array({ minLength: 20, maxLength: 20 }).map((value) => getAddress(bytesToHex(value)))
	fc.assert(
		fc.property(addresses, bytes, amount, (bound, code, value) => {
			for (const address of [undefined, bound]) {
				const contract = createContract({ abi, address, code })
				for (const creator of [contract.read.inspect, contract.write.update]) {
					for (const object of [creator, creator(value)]) {
						for (const key of ['address', 'to'] as const) {
							expect(Object.hasOwn(object, key)).toBe(address !== undefined)
							if (address !== undefined) expect(Reflect.get(object, key)).toBe(address)
						}
						expect(Object.hasOwn(object, 'code')).toBe(true)
						expect(Reflect.get(object, 'code')).toBe(code)
					}
				}
			}
		}),
		{ seed: 0xa809ad26, numRuns: 128 },
	)
})
