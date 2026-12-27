import { createEVM } from '@ethereumjs/evm'
import { createAddressFromString } from '@ethereumjs/util'
import fc from 'fast-check'
import {
	type Abi,
	bytesToHex,
	decodeErrorResult,
	decodeEventLog,
	decodeFunctionResult,
	encodeDeployData,
	encodeFunctionData,
	getAddress,
	type Hex,
	hexToBytes,
} from 'viem'
import { expect, it } from 'vitest'
import { ErrorContract } from '../src/contract-lib/ErrorContract.s.sol.js'
import { SimpleContract } from '../src/contract-lib/SimpleContract.s.sol.js'
import { archived, type LegacyAction, legacy, wrapper } from './metadataFactories.js'

const caller = createAddressFromString('0x1000000000000000000000000000000000000001')

it('deploys canonical bytecode, persists storage through bound actions and decodes emitted logs', async () => {
	const evm = await createEVM()
	const deployed = await evm.runCall({
		caller,
		data: hexToBytes(encodeDeployData(SimpleContract.deploy(19n))),
		gasLimit: 3_000_000n,
	})
	expect(deployed.execResult.exceptionError).toBeUndefined()
	expect(deployed.createdAddress).toBeDefined()
	const address = deployed.createdAddress!
	const contract = SimpleContract.withAddress(address.toString() as Hex)
	const call = async (data: Hex) => evm.runCall({ caller, to: address, data: hexToBytes(data), gasLimit: 500_000n })
	const read = async () => {
		const action = contract.read.get()
		const result = await call(encodeFunctionData({ ...action, abi: action.abi as Abi }))
		expect(result.execResult.exceptionError).toBeUndefined()
		return decodeFunctionResult({ ...action, data: bytesToHex(result.execResult.returnValue) })
	}
	expect(await read()).toBe(19n)
	for (const value of [0n, 1n, (1n << 256n) - 1n, 42n]) {
		const action = contract.write.set(value)
		expect(action.to).toBe(getAddress(address.toString()))
		const result = await call(encodeFunctionData({ ...action, abi: action.abi as Abi }))
		expect(result.execResult.exceptionError).toBeUndefined()
		expect(await read()).toBe(value)
		expect(result.execResult.logs).toHaveLength(1)
		const [emitter, topics, data] = result.execResult.logs![0]!
		const filter = contract.events.ValueSet({ fromBlock: 0n })
		expect(bytesToHex(emitter)).toBe(address.toString())
		expect(
			decodeEventLog({
				abi: filter.abi,
				eventName: filter.eventName,
				topics: topics.map((topic) => bytesToHex(topic)) as [Hex, ...Hex[]],
				data: bytesToHex(data),
			}),
		).toMatchObject({ eventName: 'ValueSet', args: { newValue: value } })
	}
	const invalid = await call('0xffffffff')
	expect(invalid.execResult.exceptionError?.error).toBe('revert')
	expect(await read()).toBe(42n)
})

it('executes canonical revert bytecode and decodes errors from the production action ABI', async () => {
	const evm = await createEVM()
	const deployed = await evm.runCall({
		caller,
		data: hexToBytes(encodeDeployData(ErrorContract.deploy())),
		gasLimit: 3_000_000n,
	})
	expect(deployed.execResult.exceptionError).toBeUndefined()
	const contract = ErrorContract.withAddress(deployed.createdAddress!.toString() as Hex)
	const cases = [
		[contract.write.revertWithCustomErrorMultipleParams(), 'ErrorWithMultipleParams', undefined],
		[contract.write.revertWithSimpleCustomError(), 'SimpleError', undefined],
		[contract.write.revertWithCustomErrorSingleParam(), 'ErrorWithSingleParam', [100n]],
		[contract.write.revertWithStringError(), 'Error', ['This is a string error message']],
		[contract.write.revertWithRequireAndMessage(), 'Error', ['Require failed with message']],
		[contract.write.panicWithAssertFailure(), 'Panic', [1n]],
		[contract.write.panicWithArithmeticOverflow(), 'Panic', [17n]],
		[contract.write.panicWithDivisionByZero(), 'Panic', [18n]],
		[contract.write.panicWithArrayOutOfBounds(), 'Panic', [50n]],
	] as const
	for (const [action, errorName, args] of cases) {
		const result = await evm.runCall({
			caller,
			to: deployed.createdAddress!,
			data: hexToBytes(encodeFunctionData({ ...action, abi: action.abi as Abi })),
			gasLimit: 500_000n,
		})
		expect(result.execResult.exceptionError?.error).toBe('revert')
		const data = bytesToHex(result.execResult.returnValue)
		const decoded = decodeErrorResult({ abi: action.abi, data })
		expect(decoded.errorName).toBe(errorName)
		if (args !== undefined) expect(decoded.args).toEqual(args)
		if (errorName === 'SimpleError') expect(decoded.args).toBeUndefined()
		if (errorName === 'ErrorWithMultipleParams') {
			expect(decoded.args).toEqual([
				expect.any(String),
				'0x9c22ff5f21f0b81b113e63f7db6da94fedef11b2119b4088b89664fb9a3cb658',
				['0x0000000000000000000000000000000000000001', '0x0000000000000000000000000000000000000002'],
			])
		}
		if (errorName.startsWith('ErrorWith') || errorName === 'SimpleError') {
			expect(() => decodeErrorResult({ abi: action.abi.filter((item) => item.type !== 'error'), data })).toThrow()
		}
	}
	for (const action of [contract.write.revertWithoutMessage(), contract.write.revertWithRequireNoMessage()]) {
		const result = await evm.runCall({
			caller,
			to: deployed.createdAddress!,
			data: hexToBytes(encodeFunctionData({ ...action, abi: action.abi as Abi })),
			gasLimit: 500_000n,
		})
		expect(result.execResult.exceptionError?.error).toBe('revert')
		expect(bytesToHex(result.execResult.returnValue)).toBe('0x')
		expect(() => decodeErrorResult({ abi: action.abi, data: '0x' })).toThrow()
	}
})

it('executes injected runtime code from production withCode actions without installing account bytecode', async () => {
	const evm = await createEVM()
	const destination = createAddressFromString('0x2000000000000000000000000000000000000002')
	const contract = SimpleContract.withAddress(destination.toString() as Hex).withCode(SimpleContract.deployedBytecode!)
	const write = contract.write.set(73n)
	expect(write.code).toBe(SimpleContract.deployedBytecode)
	expect(await evm.stateManager.getCode(destination)).toHaveLength(0)
	const result = await evm.runCall({
		caller,
		to: destination,
		code: hexToBytes(write.code),
		data: hexToBytes(encodeFunctionData(write)),
		gasLimit: 500_000n,
	})
	expect(result.execResult.exceptionError).toBeUndefined()
	const action = contract.read.get()
	const read = await evm.runCall({
		caller,
		to: destination,
		code: hexToBytes(action.code),
		data: hexToBytes(encodeFunctionData({ ...action, abi: action.abi as Abi })),
		gasLimit: 500_000n,
	})
	expect(read.execResult.exceptionError).toBeUndefined()
	expect(decodeFunctionResult({ ...action, data: bytesToHex(read.execResult.returnValue) })).toBe(73n)
	expect(await evm.stateManager.getCode(destination)).toHaveLength(0)
	// Without the injected code the destination returns no bytes, which cannot
	// satisfy the same uint256 result ABI.
	const empty = await evm.runCall({
		caller,
		to: destination,
		data: hexToBytes(encodeFunctionData({ ...action, abi: action.abi as Abi })),
		gasLimit: 500_000n,
	})
	expect(bytesToHex(empty.execResult.returnValue)).toBe('0x')
	expect(() => decodeFunctionResult({ ...action, data: '0x' })).toThrow()
})

it('fuzzes constructor argument propagation through actual deployment and storage reads', {
	timeout: 60_000,
}, async () => {
	await fc.assert(
		fc.asyncProperty(
			fc.oneof(fc.constantFrom(0n, (1n << 256n) - 1n), fc.bigInt({ min: 0n, max: (1n << 256n) - 1n })),
			async (initial) => {
				const evm = await createEVM()
				const deployed = await evm.runCall({
					caller,
					data: hexToBytes(encodeDeployData(SimpleContract.deploy(initial))),
					gasLimit: 3_000_000n,
				})
				expect(deployed.execResult.exceptionError).toBeUndefined()
				const contract = SimpleContract.withAddress(deployed.createdAddress!.toString() as Hex)
				const action = contract.read.get()
				const result = await evm.runCall({
					caller,
					to: deployed.createdAddress!,
					data: hexToBytes(encodeFunctionData(action)),
					gasLimit: 500_000n,
				})
				expect(result.execResult.exceptionError).toBeUndefined()
				expect(decodeFunctionResult({ ...action, data: bytesToHex(result.execResult.returnValue) })).toBe(initial)
			},
		),
		{ seed: 0x6821296, numRuns: 32 },
	)
})

it('uses the runtime code carried by f2d4ac43 to write and read storage at an empty address', async () => {
	const evm = await createEVM()
	const address = '0x2000000000000000000000000000000000000002'
	const to = createAddressFromString(address)
	const params = {
		address,
		methods: SimpleContract.abi.filter((item) => item.type === 'function'),
		bytecode: SimpleContract.bytecode,
		deployedBytecode: SimpleContract.deployedBytecode,
	} as const
	const call = async (action: LegacyAction) => {
		const result = await evm.runCall({
			caller,
			to,
			...(action.code === undefined ? {} : { code: hexToBytes(action.code) }),
			data: hexToBytes(encodeFunctionData(action)),
			gasLimit: 500_000n,
		})
		expect(result.execResult.exceptionError).toBeUndefined()
		return bytesToHex(result.execResult.returnValue)
	}
	const oldRead = legacy.old.read(params)['get']!()
	const fixedRead = legacy.fixed.read(params)['get']!()
	const read = async () => decodeFunctionResult({ ...fixedRead, data: await call(fixedRead) })
	await call(legacy.old.write(params)['set']!(12n))
	expect(await read()).toBe(0n)
	await call(legacy.fixed.write(params)['set']!(12n))
	expect(await call(oldRead)).toBe('0x')
	expect(await read()).toBe(12n)
	const script = { ...params, name: 'Sample', humanReadableAbi: ['function get() view returns (uint256)'] }
	const before = wrapper.old(script).read['get']!()
	const after = wrapper.fixed(script).read['get']!()
	expect(before.deployedBytecode).toBeUndefined()
	expect(after.deployedBytecode).toBe(SimpleContract.deployedBytecode)
	expect(await call({ ...before, code: before.deployedBytecode })).toBe('0x')
	expect(await call({ ...after, code: after.deployedBytecode })).toBe(await call(fixedRead))
	const current = SimpleContract.withAddress(address).withCode(SimpleContract.deployedBytecode!)
	expect(await call(current.read.get())).toBe(await call(fixedRead))
	expect(await evm.stateManager.getCode(to)).toHaveLength(0)
})

it('da8dec29 exposes the original creation bytes to an event consumer through deployment', async () => {
	const evm = await createEVM()
	const params = { abi: SimpleContract.abi, bytecode: SimpleContract.bytecode }
	const old = archived.old.event(params)['ValueSet']!({})
	const fixed = archived.fixed.event(params)['ValueSet']!({})
	expect(old).not.toHaveProperty('bytecode')
	expect(fixed.bytecode).toBeDefined()
	const current = SimpleContract.events.ValueSet({})
	expect(current.bytecode).toBe(fixed.bytecode)
	const deployment = SimpleContract.deploy(682n)
	const fromFilter = encodeDeployData({ ...deployment, bytecode: fixed.bytecode! })
	expect(fromFilter).toBe(encodeDeployData(deployment))
	const deployed = await evm.runCall({ caller, data: hexToBytes(fromFilter), gasLimit: 3_000_000n })
	expect(deployed.execResult.exceptionError).toBeUndefined()
	expect(deployed.createdAddress).toBeDefined()
	const read = SimpleContract.withAddress(deployed.createdAddress!.toString() as Hex).read.get()
	const result = await evm.runCall({
		caller,
		to: deployed.createdAddress!,
		data: hexToBytes(encodeFunctionData(read)),
		gasLimit: 500_000n,
	})
	expect(result.execResult.exceptionError).toBeUndefined()
	expect(decodeFunctionResult({ ...read, data: bytesToHex(result.execResult.returnValue) })).toBe(682n)
})
