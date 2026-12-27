import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { InvalidBytecodeError, InvalidParamsError } from '@tevm/errors'
import { formatAbi } from '@tevm/utils'
import fc from 'fast-check'
import {
	type Abi,
	concatHex,
	decodeErrorResult,
	encodeAbiParameters,
	encodeErrorResult,
	encodeFunctionData,
	parseAbi,
	toFunctionSelector,
} from 'viem'
import { describe, expect, it } from 'vitest'
import { createContract } from '../src/createContract.js'
import { resolve as resolveAfter } from './history/9cff1bbb1a5d87eadff5b01b288e5f46732f7c71/new/createContract.js'
import { resolve as resolveBefore } from './history/9cff1bbb1a5d87eadff5b01b288e5f46732f7c71/old/createContract.js'
import { writeFactory as classifiedWrite } from './history/23bb9d3b551b0bf08668f1c3bb4f4a8a782eddf9/new/write/writeFactory.js'
import { writeFactory as unclassifiedWrite } from './history/23bb9d3b551b0bf08668f1c3bb4f4a8a782eddf9/old/write/writeFactory.js'
import { replay as readAfterErrors } from './history/826c7fadb3d319da91eb11098aaefc293cd1d6c8/new/read/readFactory.js'
import { replay as writeAfterErrors } from './history/826c7fadb3d319da91eb11098aaefc293cd1d6c8/new/write/writeFactory.js'
import { replay as readBeforeErrors } from './history/826c7fadb3d319da91eb11098aaefc293cd1d6c8/old/read/readFactory.js'
import { replay as writeBeforeErrors } from './history/826c7fadb3d319da91eb11098aaefc293cd1d6c8/old/write/writeFactory.js'
import { createContract as historicalAfter } from './history/ca2e4c3a334c89573a8e242228e0fbe87590cf97/new/createContract.js'
import { createContract as historicalBefore } from './history/ca2e4c3a334c89573a8e242228e0fbe87590cf97/old/createContract.js'

const historicalOld = historicalBefore as unknown as typeof createContract
const historicalFixed = historicalAfter as unknown as typeof createContract
const address = '0x0000000000000000000000000000000000000001' as const
const overloaded = parseAbi([
	'function sample(uint256 id) view returns (uint256)',
	'function sample(address owner) pure returns (uint256)',
	'function update(uint256 id)',
	'event Changed(uint256 indexed id)',
	'event Changed(address indexed owner)',
	'error Denied(uint256 id)',
])

describe('diff-backed production source replays', () => {
	it('pins every fixture and verifies original Git blob IDs for complete modules', () => {
		const root = new URL('./history/', import.meta.url)
		const records = JSON.parse(readFileSync(new URL('provenance.json', root), 'utf8')) as {
			revision: string
			side: string
			source: string
			fixtureSha256: string
			gitBlob?: string
			scope?: string
		}[]
		expect(records).toHaveLength(32)
		const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
			.filter((file) => /\.[jt]s$/.test(file))
			.map((file) => file.replaceAll('\\', '/'))
		const unseen = new Set(files)
		expect(records.filter(({ gitBlob }) => gitBlob)).toHaveLength(26)
		for (const record of records) {
			const path = `${record.revision}/${record.side}/${record.source.replace(/^packages\/(contract|core)\/src\//, '')}`
			expect(unseen.delete(path)).toBe(true)
			const bytes = readFileSync(new URL(path, root))
			expect(createHash('sha256').update(bytes).digest('hex')).toBe(record.fixtureSha256)
			if (record.gitBlob) {
				const original = record.source.startsWith('packages/core/')
					? Buffer.from(
							bytes
								.toString('utf8')
								.replace("import { formatAbi } from '@tevm/utils'", "import { formatAbi } from 'abitype'")
								.replace("import { parseAbi } from '@tevm/utils'", "import { parseAbi } from 'abitype'")
								.replace("from '../../../metadataFactories.js'", "from './EvmtsContract'")
								.replaceAll("from '../../3af1827637ef43d351398578e8cfbbd825dbb98d/new/", "from './"),
						)
					: bytes
				const blob = createHash('sha1').update(`blob ${original.length}\0`).update(original).digest('hex')
				expect(blob).toBe(record.gitBlob)
			} else {
				expect(record.scope).toContain('wrapper')
			}
		}
		expect([...unseen]).toEqual([])
	})

	it('23bb9d3b551b0bf08668f1c3bb4f4a8a782eddf9 removes reads from writes and retains injected write code', () => {
		const methods = parseAbi([
			'function observe() view',
			'function compute() pure',
			'function store(uint256 x)',
			'function pay() payable',
		])
		const params = { methods, code: '0x6000' as const, address }
		const old = unclassifiedWrite(params)
		const fixed = classifiedWrite(params)
		expect(Object.keys(old)).toEqual(['observe', 'compute', 'store', 'pay'])
		expect(Object.keys(fixed)).toEqual(['store', 'pay'])
		expect(old['store']!(7n)).not.toHaveProperty('code')
		expect(fixed['store']!(7n)).toMatchObject({ code: params.code, address, to: address, args: [7n] })
		expect(
			encodeFunctionData(fixed['store']!(7n) as { abi: Abi; functionName: string; args: readonly unknown[] }),
		).toBe(encodeFunctionData({ abi: methods, functionName: 'store', args: [7n] }))
		const current = createContract({ abi: methods, code: params.code, address })
		expect(current.write.store(7n)).toMatchObject(fixed['store']!(7n))
	})

	it('ca2e4c3a334c89573a8e242228e0fbe87590cf97 preserves overloads and prevents event filter identity replacement', () => {
		const params = { abi: overloaded, address }
		const old = historicalOld(params)
		const fixed = historicalFixed(params)
		expect(old.events.Changed.abi).toHaveLength(1)
		expect(fixed.events.Changed.abi).toHaveLength(2)
		const forged = {
			eventName: 'Forged',
			abi: [],
			humanReadableAbi: [],
			address: '0x0000000000000000000000000000000000000002',
			fromBlock: 0n,
		} as never
		expect(old.events.Changed(forged)).toMatchObject({ eventName: 'Forged', abi: [] })
		for (const contract of [fixed, createContract(params)]) {
			expect(contract.events.Changed(forged)).toMatchObject({
				eventName: 'Changed',
				abi: overloaded.filter((x) => x.type === 'event'),
				address,
				fromBlock: 0n,
			})
			expect(contract.read.sample(7n).humanReadableAbi).toEqual(
				formatAbi(overloaded.filter((x) => x.type === 'function' && x.name === 'sample')),
			)
		}
		expect(old.read.sample(7n).humanReadableAbi).toHaveLength(1)
	})

	it('ca2e4c3a334c89573a8e242228e0fbe87590cf97 rejects typed missing-bytecode failures and protects absent metadata', () => {
		for (const factory of [historicalFixed, createContract]) {
			const contract = factory({ abi: overloaded })
			expect(() => contract.deploy()).toThrow(InvalidBytecodeError)
			const filter = contract.events.Changed({})
			expect(Object.hasOwn(filter, 'address')).toBe(false)
			expect(Object.hasOwn(filter, 'bytecode')).toBe(false)
		}
		const old = historicalOld({ abi: overloaded })
		expect(() => old.deploy()).not.toThrow(InvalidBytecodeError)
		expect(() => old.deploy()).toThrow('Bytecode is required')
		expect(Object.hasOwn(old.events.Changed({}), 'address')).toBe(true)
	})

	it('fuzzes prototype collisions against both exact historical sides and current production', () => {
		fc.assert(
			fc.property(
				fc.constantFrom('__proto__', 'constructor', 'toString', 'hasOwnProperty'),
				fc.integer({ min: 0, max: 3 }),
				(name, mode) => {
					const mutability = ['view', 'pure', 'nonpayable', 'payable'][mode]!
					const abi: Abi = [
						{
							type: 'function',
							name,
							stateMutability: mutability as 'view' | 'pure' | 'nonpayable' | 'payable',
							inputs: [{ name: 'id', type: 'uint256' }],
							outputs: [],
						},
						{ type: 'event', name, inputs: [{ name: 'id', type: 'uint256', indexed: true }] },
					]
					const old = historicalOld({ abi })
					for (const factory of [historicalFixed, createContract]) {
						const contract = factory({ abi })
						const map = mode < 2 ? contract.read : contract.write
						expect(Object.getPrototypeOf(map)).toBeNull()
						expect(Object.hasOwn(map, name)).toBe(true)
						expect(Object.hasOwn(contract.events, name)).toBe(true)
						const creator = map[name as keyof typeof map] as unknown as (value: bigint) => {
							abi: Abi
							functionName: string
							args: readonly unknown[]
						}
						expect(encodeFunctionData(creator(19n))).toBe(
							concatHex([toFunctionSelector(`${name}(uint256)`), encodeAbiParameters([{ type: 'uint256' }], [19n])]),
						)
					}
					const oldMap = mode < 2 ? old.read : old.write
					expect(Object.getPrototypeOf(oldMap)).not.toBeNull()
					if (name === '__proto__') expect(Object.hasOwn(oldMap, name)).toBe(false)
				},
			),
			{ seed: 0xca2e4, numRuns: 128 },
		)
	})

	it('measures deterministic hot-path ABI allocations across old, fixed, and current code', () => {
		for (const [factory, expectedCopies] of [
			[historicalOld, 2048],
			[historicalFixed, 1],
			[createContract, 1],
		] as const) {
			const contract = factory({ abi: overloaded })
			const seen = new Set<Abi>()
			for (let i = 0; i < 2048; i++) {
				const action = contract.read.sample(BigInt(i))
				seen.add(action.abi)
				expect(encodeFunctionData(action)).toBe(
					encodeFunctionData({ abi: overloaded, functionName: 'sample', args: [BigInt(i)] }),
				)
			}
			expect(seen.size).toBe(expectedCopies)
		}
	})
})

it('826c7fadb3d319da91eb11098aaefc293cd1d6c8 creator bodies preserve custom errors for reads and writes', () => {
	const methods = parseAbi(['function lookup(uint256 id) view', 'function store(uint256 id)'])
	const errors = parseAbi(['error Denied(uint256 id)'])
	fc.assert(
		fc.property(fc.bigInt({ min: 0n, max: (1n << 256n) - 1n }), (id) => {
			const data = encodeErrorResult({ abi: errors, errorName: 'Denied', args: [id] })
			for (const [old, fixed, method] of [
				[readBeforeErrors, readAfterErrors, methods[0]!],
				[writeBeforeErrors, writeAfterErrors, methods[1]!],
			] as const) {
				const params = { methods, errors, address, code: '0x' }
				const missing = old(params, method)(id)
				const retained = fixed(params, method)(id)
				expect(() => decodeErrorResult({ abi: missing.abi, data })).toThrow()
				expect(decodeErrorResult({ abi: retained.abi, data })).toMatchObject({ errorName: 'Denied', args: [id] })
				expect(encodeFunctionData(retained)).toBe(encodeFunctionData(missing))
			}
		}),
		{ seed: 0x826c7, numRuns: 128 },
	)
})

it('e626b40d7004e528dabf02f59c34436c9c6667ee diagnostic hunk avoids a doubled documentation URL', () => {
	// Exact changed constructor operands; this replays the diagnostic hunk only.
	const old = new InvalidParamsError('Must provide either humanReadableAbi or abi', {
		docsPath: 'https://tevm.sh/learn/contracts/',
	})
	const fixed = new InvalidParamsError('Must provide either humanReadableAbi or abi', { docsPath: '/learn/contracts/' })
	expect(String(old)).toContain('https://tevm.shhttps://tevm.sh/learn/contracts/')
	expect(String(fixed)).toContain('Docs: https://tevm.sh/learn/contracts/')
	expect(String(fixed)).not.toContain('https://tevm.shhttps://')
	expect(() => createContract({} as never)).toThrow(fixed.shortMessage)
})

it('9cff1bbb1a5d87eadff5b01b288e5f46732f7c71 resolves JSON and human-readable inputs with explicit precedence', () => {
	const humanReadableAbi = ['function balance(uint256 id) view returns (uint256)'] as const
	const abi = parseAbi(humanReadableAbi)
	// Old resolver has no JSON input; the cast exercises its actual JS boundary.
	expect(() => resolveBefore({ abi } as unknown as { humanReadableAbi: typeof humanReadableAbi })).toThrow()
	expect(resolveBefore({ humanReadableAbi })).toEqual(resolveAfter({ abi, humanReadableAbi: undefined }))
	expect(resolveAfter({ abi, humanReadableAbi: ['function wrong()'] })).toEqual({
		abi,
		humanReadableAbi: formatAbi(abi),
	})
	expect(() => resolveAfter({ abi: undefined, humanReadableAbi: undefined })).toThrow(InvalidParamsError)
	for (const input of [{ abi }, { humanReadableAbi }, { abi, humanReadableAbi: ['function wrong()'] }] as const) {
		const current = createContract(input as unknown as { abi: typeof abi })
		expect(current.abi).toEqual(abi)
		expect(encodeFunctionData(current.read.balance(42n))).toBe(
			encodeFunctionData({ abi, functionName: 'balance', args: [42n] }),
		)
	}
})
