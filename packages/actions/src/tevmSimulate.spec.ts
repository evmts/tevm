import { createZevmEngine, type EngineRequest, type JsonValue, type ZevmEngine } from '@tevm/node'
import { type Address, getAddress, type Hex, pad, parseAbi, toHex } from 'viem'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bytecode } from '../fixtures/tokens.js'
import type { RpcClient, SimulateParams } from './index.js'
import { tevmDeploy, tevmSimulate } from './index.js'
import { readErc20Balance } from './readErc20Balance.js'
import { solidityMappingSlot } from './solidityMappingSlot.js'

const abi = parseAbi([
	'function approve(address spender, uint256 value) returns (bool)',
	'function transfer(address to, uint256 value) returns (bool)',
	'function transferFrom(address from, address to, uint256 value) returns (bool)',
	'function allowance(address owner, address spender) view returns (uint256)',
	'function inverse(uint256 value) pure returns (uint256)',
	'function mint(address to, uint256 tokenId)',
	'error Insufficient(uint256 available, uint256 required)',
])
const recipient = getAddress('0x00000000000000000000000000000000000beef1')
const outsider = getAddress('0x00000000000000000000000000000000000a11ce')
let engine: ZevmEngine
let owner: Address
let spender: Address
let token: Address

beforeEach(async () => {
	engine = createZevmEngine()
	const [first, second] = (await engine.request({ method: 'eth_accounts' })) as Address[]
	if (!first || !second) throw new Error('Expected two accounts for simulation')
	owner = getAddress(first)
	spender = getAddress(second)
	token = getAddress((await tevmDeploy(engine, { bytecode: bytecode.Token0 })).createdAddress as Address)
})
afterEach(async () => {
	await engine.close()
})

/** Intercept methods on top of the real engine. */
const intercept = (handlers: Record<string, (request: EngineRequest) => Promise<JsonValue>>): RpcClient => ({
	request: (request) => handlers[request.method]?.(request) ?? engine.request(request),
})
const methodNotFound = () => Promise.reject(Object.assign(new Error('Method not found'), { code: -32601 }))
const withoutSimulateV1 = () => intercept({ eth_simulateV1: methodNotFound })
const chainState = async () => ({
	block: await engine.request({ method: 'eth_blockNumber' }),
	owner: await readErc20Balance(engine, token, owner),
	recipient: await readErc20Balance(engine, token, recipient),
	nonce: await engine.request({ method: 'eth_getTransactionCount', params: [owner, 'latest'] }),
	allowance: await engine.request({
		method: 'eth_getStorageAt',
		params: [token, solidityMappingSlot(spender, solidityMappingSlot(owner, 1n)), 'latest'],
	}),
})
const approveThenTransferFrom = (): SimulateParams['calls'] => [
	{ from: owner, to: token, abi, functionName: 'approve', args: [spender, 40n] },
	{ from: spender, to: token, abi, functionName: 'transferFrom', args: [owner, recipient, 25n] },
	{ from: spender, to: token, abi, functionName: 'allowance', args: [owner, spender] },
]

describe.each([
	['eth_simulateV1', () => engine as RpcClient],
	['snapshot fallback', withoutSimulateV1],
])('tevmSimulate via %s', (_name, client) => {
	it('carries state between calls and leaves chain state untouched', async () => {
		const before = await chainState()
		const result = await tevmSimulate(client(), { calls: approveThenTransferFrom() })
		expect(result.success).toBe(true)
		expect(result.calls.map((call) => call.result)).toEqual([true, true, 15n])
		expect(result.calls.every((call) => call.gasUsed > 21_000n)).toBe(true)
		expect(result.totalGasUsed).toBe(result.calls.reduce((sum, call) => sum + call.gasUsed, 0n))
		expect(result.assetChanges).toEqual([{ type: 'erc20', token, from: owner, to: recipient, amount: 25n }])
		expect(result.calls[1]!.logs).toHaveLength(1)
		if (_name === 'eth_simulateV1') {
			expect([result.stateDiff, result.callTrace]).toEqual([null, null])
		} else if (result.stateDiff !== null) {
			expect(result.stateDiff).toHaveLength(3)
			expect(result.callTrace).toHaveLength(3)
		} else {
			expect(result.callTrace).toBeNull()
		}
		expect(await chainState()).toEqual(before)
	})

	it('reports native value movements', async () => {
		const result = await tevmSimulate(client(), { calls: [{ to: recipient, value: 5n }] })
		expect(result.assetChanges).toEqual([{ type: 'native', from: owner, to: recipient, amount: 5n }])
		expect(await engine.request({ method: 'eth_getBalance', params: [recipient, 'latest'] })).toBe('0x0')
	})

	it('keeps every call result when return data does not match the ABI outputs', async () => {
		const result = await tevmSimulate(client(), {
			calls: [
				{ from: owner, to: recipient, abi, functionName: 'approve', args: [spender, 40n] },
				{ from: owner, to: token, abi, functionName: 'transfer', args: [recipient, 25n] },
			],
		})
		expect(result.success).toBe(true)
		expect(result.calls[0]).toMatchObject({ success: true, returnData: '0x' })
		expect(result.calls[0]).not.toHaveProperty('result')
		expect(result.calls[1]!.result).toBe(true)
		expect(result.assetChanges).toEqual([{ type: 'erc20', token, from: owner, to: recipient, amount: 25n }])
	})

	it('decodes Error(string), Panic(uint256) and custom ABI errors', async () => {
		const result = await tevmSimulate(client(), {
			calls: [
				{ from: spender, to: token, abi, functionName: 'transferFrom', args: [owner, recipient, 1n] },
				{ to: token, abi, functionName: 'inverse', args: [0n] },
				{ from: spender, to: token, abi, functionName: 'transfer', args: [recipient, 2n] },
				{ to: token, abi, functionName: 'inverse', args: [1n] },
			],
		})
		expect(result.success).toBe(false)
		expect(result.calls.map((call) => call.success)).toEqual([false, false, false, true])
		expect(result.calls[0]!.error).toMatchObject({ errorName: 'Error', reason: 'ERC20: insufficient allowance' })
		expect(result.calls[1]!.error).toMatchObject({ errorName: 'Panic', panicCode: 0x12n })
		expect(result.calls[2]!.error).toMatchObject({ errorName: 'Insufficient', args: [0n, 2n] })
		expect(result.calls[3]!.result).toBe(1n)
		expect(result.assetChanges).toEqual([])
	})

	it('reports ERC-721 transfers and accepts state overrides', async () => {
		const nft = getAddress((await tevmDeploy(engine, { bytecode: bytecode.Nft })).createdAddress as Address)
		const result = await tevmSimulate(client(), {
			stateOverride: {
				[token]: { stateDiff: { [solidityMappingSlot(outsider, 0n)]: toHex(100n, { size: 32 }) } },
				[outsider]: { balance: toHex(10n ** 18n) },
			},
			calls: [
				{ to: nft, abi, functionName: 'mint', args: [recipient, 7n] },
				{ from: outsider, to: token, abi, functionName: 'transfer', args: [recipient, 100n] },
			],
		})
		expect(result.success).toBe(true)
		expect(result.assetChanges).toEqual([
			{ type: 'erc721', token: nft, from: '0x0000000000000000000000000000000000000000', to: recipient, tokenId: 7n },
			{ type: 'erc20', token, from: outsider, to: recipient, amount: 100n },
		])
		expect(await readErc20Balance(engine, token, outsider)).toBe(0n)
	})

	it('keeps results and transfers when a call returns no data for its declared outputs', async () => {
		// `transfer(address,uint256)` that emits Transfer and returns nothing, like USDT on mainnet.
		const transferTopic = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
		const noReturnToken = getAddress('0x00000000000000000000000000000000000da7a0')
		const stateOverride = { [noReturnToken]: { code: `0x6024355f52600435337f${transferTopic}60205fa300` } }
		const result = await tevmSimulate(client(), {
			calls: [
				{ from: owner, to: noReturnToken, abi, functionName: 'transfer', args: [recipient, 5n] },
				{ from: owner, to: token, abi, functionName: 'transfer', args: [recipient, 7n] },
			],
			stateOverride,
		})
		expect(result.success).toBe(true)
		expect(result.calls[0]).toMatchObject({ success: true, returnData: '0x' })
		expect(result.calls.map((call) => call.result)).toEqual([undefined, true])
		expect(result.assetChanges).toEqual([
			{ type: 'erc20', token: noReturnToken, from: owner, to: recipient, amount: 5n },
			{ type: 'erc20', token, from: owner, to: recipient, amount: 7n },
		])
	})
})

describe('tevmSimulate tracing', () => {
	const prestate = { pre: { [recipient]: { balance: '0x1' } }, post: { [recipient]: { balance: '0x0' } } }
	const tracing = (extra: Record<string, (request: EngineRequest) => Promise<JsonValue>> = {}) => {
		const seen: string[] = []
		const client = intercept({
			debug_traceCall: async ({ params }) => {
				const config = (params as [unknown, unknown, { tracer: string }])[2]
				seen.push(config.tracer)
				return config.tracer === 'prestateTracer' ? prestate : { type: 'CALL', calls: [], tracer: seen.length }
			},
			...extra,
		})
		return { client, seen }
	}

	it('keeps traced bundles on V1 with consistent block numbers and no snapshots', async () => {
		const { client, seen } = tracing({ evm_snapshot: methodNotFound })
		const before = await chainState()
		const calls = [...approveThenTransferFrom(), { from: owner, to: outsider }, { from: owner, to: outsider }]
		const stateOverride = { [outsider]: { code: '0x4360005260206000f3' } }
		const result = await tevmSimulate(client, { calls, stateOverride, trace: true })
		const untraced = await tevmSimulate(client, { calls, stateOverride, trace: false })
		expect(result).toEqual({ ...untraced, executionId: result.executionId })
		expect(result.calls.slice(0, 3).map((call) => call.result)).toEqual([true, true, 15n])
		expect(BigInt(result.calls[3]!.returnData)).toBe(BigInt(before.block as Hex) + 1n)
		expect(result.calls[4]!.returnData).toBe(result.calls[3]!.returnData)
		expect([result.stateDiff, result.callTrace, seen]).toEqual([null, null, []])
		expect(await chainState()).toEqual(before)
	})

	it('labels separate replays for each call in the exclusive snapshot fallback', async () => {
		const { client, seen } = tracing({ eth_simulateV1: methodNotFound })
		const before = await chainState()
		const result = await tevmSimulate(client, { trace: 'replay', calls: approveThenTransferFrom() })
		expect(result.calls.map((call) => call.result)).toEqual([true, true, 15n])
		expect([result.stateDiff, result.callTrace]).toEqual([null, null])
		expect(result.calls.map((call) => call.inspection)).toMatchObject(
			[2, 4, 6].map(() => ({ source: 'replay', executionId: null, stateDiff: prestate })),
		)
		expect(result.calls.map((call) => call.inspection)).toMatchObject(
			[2, 4, 6].map((tracer) => ({ callTrace: { type: 'CALL', calls: [], tracer } })),
		)
		expect(seen).toEqual([
			'prestateTracer',
			'callTracer',
			'prestateTracer',
			'callTracer',
			'prestateTracer',
			'callTracer',
		])
		expect(await chainState()).toEqual(before)
	})

	it('separates explicit replays from a single eth_simulateV1 call', async () => {
		const { client } = tracing()
		const result = await tevmSimulate(client, {
			trace: 'replay',
			calls: [{ to: token, abi, functionName: 'inverse', args: [1n] }],
		})
		expect(result.calls[0]).toMatchObject({
			result: 1n,
			stateDiff: null,
			callTrace: null,
			inspection: { source: 'replay', executionId: null, stateDiff: prestate, callTrace: { type: 'CALL' } },
		})
	})

	it('reports each trace independently and traces with normalized parameters', async () => {
		const traces: EngineRequest[] = []
		const client = intercept({
			debug_traceCall: async (request) => {
				traces.push(request)
				return traces.length === 1 ? null : { type: 'CALL' }
			},
		})
		const calls = [{ from: owner, to: recipient, data: '0x' as const }]
		const result = await tevmSimulate(client, {
			trace: 'replay',
			calls,
			stateOverride: { [recipient]: { stateDiff: { '0x0': '0x1' } } },
		})
		const stateOverrides = { [recipient]: { stateDiff: { [toHex(0n, { size: 32 })]: toHex(1n, { size: 32 }) } } }
		expect(traces.map(({ params }) => params)).toEqual([
			[calls[0], 'latest', { tracer: 'prestateTracer', tracerConfig: { diffMode: true }, stateOverrides }],
			[calls[0], 'latest', { tracer: 'callTracer', stateOverrides }],
		])
		expect(result.stateDiff).toBeNull()
		expect(result.calls[0]?.inspection).toMatchObject({ stateDiff: null, callTrace: { type: 'CALL' } })
	})

	it.each([null, { structLogs: [] }])(
		'keeps supported trace data when another tracer returns %j',
		async (unavailable) => {
			const { client } = tracing({
				debug_traceCall: async ({ params }) =>
					(params as [unknown, unknown, { tracer: string }])[2].tracer === 'prestateTracer'
						? unavailable
						: { type: 'CALL' },
			})
			const result = await tevmSimulate(client, { trace: 'replay', calls: [{ to: recipient }] })
			expect(result.stateDiff).toBeNull()
			expect(result.calls[0]?.inspection).toMatchObject({ stateDiff: null, callTrace: { type: 'CALL' } })
		},
	)

	it('keeps a prestate diff when the call tracer rejects', async () => {
		const { client } = tracing({
			debug_traceCall: async ({ params }) => {
				if ((params as [unknown, unknown, { tracer: string }])[2].tracer === 'prestateTracer') return prestate
				throw new Error('Tracer unavailable')
			},
		})
		const result = await tevmSimulate(client, { trace: 'replay', calls: [{ to: recipient }] })
		expect(result.calls[0]?.inspection).toMatchObject({ stateDiff: prestate, callTrace: null })
		expect(result.stateDiff).toBeNull()
		expect(result.callTrace).toBeNull()
	})

	it('degrades to null traces when unsupported and skips tracing when disabled', async () => {
		const withoutTracer = intercept({ eth_simulateV1: async () => [{ calls: [{ status: '0x1', gasUsed: '0x5208' }] }] })
		const degraded = await tevmSimulate(withoutTracer, { calls: [{ to: recipient }] })
		expect([degraded.stateDiff, degraded.calls[0]!.callTrace]).toEqual([null, null])
		const traced = await tevmSimulate(engine, { calls: [{ to: recipient }] })
		if (traced.stateDiff !== null) {
			expect(traced.stateDiff).toHaveLength(1)
			expect(traced.calls[0]!.callTrace).toBeTruthy()
		} else {
			expect(traced.calls[0]!.callTrace).toBeNull()
		}
		const { client, seen } = tracing()
		const untraced = await tevmSimulate(client, { calls: [{ to: recipient }], trace: false })
		expect([untraced.stateDiff, untraced.callTrace, seen]).toEqual([null, null, []])
	})

	it('ignores backends that answer tracer requests with struct logs', async () => {
		const client = intercept({ debug_traceCall: async () => ({ structLogs: [] }) })
		const replay = await tevmSimulate(client, { trace: 'replay', calls: [{ to: recipient }] })
		expect(replay.calls[0]?.inspection).toMatchObject({ stateDiff: null, callTrace: null })
	})
})

describe('tevmSimulate edge cases', () => {
	it('requires eth_simulateV1 for historical blocks', async () => {
		await expect(tevmSimulate(withoutSimulateV1(), { calls: [{ to: recipient }], blockTag: '0x0' })).rejects.toThrow(
			'Simulating at block 0x0 requires eth_simulateV1',
		)
	})

	it('rethrows eth_simulateV1 failures other than a missing method', async () => {
		const client = intercept({ eth_simulateV1: () => Promise.reject(new Error('boom')) })
		await expect(tevmSimulate(client, { calls: [{ to: recipient }], trace: false })).rejects.toThrow('boom')
	})

	it('canonicalizes historical block quantities for execution and tracing', async () => {
		const tags: JsonValue[] = []
		const client = intercept({
			eth_simulateV1: (request) => {
				tags.push((request.params as JsonValue[])[1]!)
				return engine.request(request)
			},
			debug_traceCall: async ({ params }) => {
				tags.push((params as JsonValue[])[1]!)
				return null
			},
		})
		await expect(
			tevmSimulate(client, { trace: 'replay', calls: [{ to: recipient }], blockTag: '0x00' }),
		).resolves.toMatchObject({
			success: true,
		})
		expect(tags).toEqual(['0x0', '0x0', '0x0'])
	})

	it('supplies empty bytes for missing or malformed revert data', async () => {
		const error = { code: 3, message: 'execution reverted' }
		const v1 = intercept({ eth_simulateV1: async () => [{ calls: [{ status: '0x0', gasUsed: '0x0', error }] }] })
		const fallback = intercept({
			eth_simulateV1: methodNotFound,
			eth_call: async () => {
				throw { ...error, data: '0x1' }
			},
		})
		for (const client of [v1, fallback]) {
			const result = await tevmSimulate(client, { calls: [{ to: recipient }], trace: false })
			expect(result.calls[0]!.error).toEqual({ message: 'execution reverted', data: '0x' })
		}
	})

	it('requires V1 for pending state and full storage replacement', async () => {
		let snapshots = 0
		const client = intercept({
			eth_simulateV1: methodNotFound,
			evm_snapshot: async (request) => {
				snapshots++
				return engine.request(request)
			},
		})
		const calls = [
			{
				to: token,
				abi: parseAbi(['function balanceOf(address) view returns (uint256)']),
				functionName: 'balanceOf',
				args: [owner],
			},
		]
		const stateOverride = { [token]: { state: {} } }
		await expect(tevmSimulate(client, { calls, blockTag: 'pending' })).rejects.toThrow(
			'Simulating at block pending requires eth_simulateV1',
		)
		await expect(tevmSimulate(client, { calls, stateOverride })).rejects.toThrow('Full storage replacement')
		expect(snapshots).toBe(0)
		expect((await tevmSimulate(engine, { calls, stateOverride })).calls[0]!.result).toBe(0n)
	})

	it.each([{}, [], [{ calls: [] }], [{ calls: [] }, { calls: [] }]].map((response) => ({ response })))(
		'rejects mismatched V1 block/call counts %#',
		async ({ response }) => {
			const client = intercept({ eth_simulateV1: async () => response })
			await expect(tevmSimulate(client, { calls: [{ to: recipient }, { to: token }] })).rejects.toThrow(
				'Expected one eth_simulateV1 block with 2 call results',
			)
		},
	)

	it.each([-32602, -32000, -32015])('propagates non-execution RPC error %s in a V1 result', async (code) => {
		const error = { code, message: 'invalid params' }
		const client = intercept({ eth_simulateV1: async () => [{ calls: [{ status: '0x0', gasUsed: '0x0', error }] }] })
		await expect(tevmSimulate(client, { calls: [{ to: recipient }] })).rejects.toMatchObject(error)
	})

	it('reports a real EVM halt as a V1 call result', async () => {
		const result = await tevmSimulate(engine, { calls: [{ to: token, gas: 21_001n }] })
		expect(result.calls[0]).toMatchObject({ success: false, gasUsed: 21_001n, error: { message: 'out of gas' } })
	})

	it.each(['return data out of bounds', 'contract creation code storage out of gas'])(
		'reports the EVM halt "%s" as a failed V1 call',
		async (message) => {
			const error = { code: -32015, message }
			const client = intercept({ eth_simulateV1: async () => [{ calls: [{ status: '0x0', gasUsed: '0x0', error }] }] })
			const result = await tevmSimulate(client, { calls: [{ to: recipient }], trace: false })
			expect(result.calls[0]).toMatchObject({ success: false, gasUsed: 0n, error: { message, data: '0x' } })
		},
	)

	it('reports synthetic native transfer logs only as asset changes', async () => {
		const transfer = {
			address: `0x${'ee'.repeat(20)}`,
			topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad(owner), pad(recipient)],
			data: toHex(5n, { size: 32 }),
		}
		const event = { address: token, topics: [toHex(1n, { size: 32 })], data: '0x' }
		const logs = [transfer, event]
		const client = intercept({
			eth_simulateV1: async () => [{ calls: [{ status: '0x1', gasUsed: '0x5208', returnData: '0x', logs }] }],
		})
		const result = await tevmSimulate(client, { calls: [{ from: owner, to: recipient }], trace: false })
		expect(result.calls[0]!.logs).toEqual([event])
		expect(result.calls[0]!.rawLogs).toEqual(logs)
		expect(result.assetChanges).toEqual([{ type: 'native', from: owner, to: recipient, amount: 5n }])
	})

	it('preserves EIP-7708 transfers in logs without double counting native value', async () => {
		const transfer = {
			address: '0xfffffffffffffffffffffffffffffffffffffffe',
			topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad(owner), pad(recipient)],
			data: toHex(5n, { size: 32 }),
		}
		const client = intercept({
			eth_simulateV1: async () => [{ calls: [{ status: '0x1', gasUsed: '0x5208', logs: [transfer] }] }],
		})
		const result = await tevmSimulate(client, { calls: [{ from: owner, to: recipient, value: 5n }] })
		expect(result.calls[0]?.logs).toEqual([transfer])
		expect(result.assetChanges).toEqual([{ type: 'native', from: owner, to: recipient, amount: 5n }])
	})

	it('keeps V1 events with additional topics at the native pseudo-address', async () => {
		const address = getAddress('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')
		const event = {
			address,
			topics: [
				'0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
				pad(owner),
				pad(recipient),
				toHex(8n, { size: 32 }),
			],
			data: toHex(5n, { size: 32 }),
		}
		const client = intercept({
			eth_simulateV1: async () => [{ calls: [{ status: '0x1', gasUsed: '0x5208', returnData: '0x', logs: [event] }] }],
		})
		const result = await tevmSimulate(client, { calls: [{ from: owner, to: recipient }], trace: false })
		expect(result.calls[0]!.logs).toEqual([event])
		expect(result.calls[0]!.rawLogs).toBeUndefined()
		expect(result.assetChanges).not.toContainEqual(expect.objectContaining({ type: 'native' }))
	})

	it.each([1, 2])('preserves V1 logs with non-address data in topic %i', async (index) => {
		const topics = ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad(owner), pad(recipient)]
		topics[index] = toHex(1n << 160n, { size: 32 })
		const event = { address: `0x${'ee'.repeat(20)}`, topics, data: toHex(5n, { size: 32 }) }
		const client = intercept({
			eth_simulateV1: async () => [{ calls: [{ status: '0x1', gasUsed: '0x5208', returnData: '0x', logs: [event] }] }],
		})
		const result = await tevmSimulate(client, { calls: [{ from: owner, to: recipient }], trace: false })
		expect(result.calls[0]!.logs).toEqual([event])
		expect(result.assetChanges).toEqual([])
	})

	it('keeps real receipt events even at the V1 pseudo-address', async () => {
		const address = getAddress('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')
		const event = {
			address,
			topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad(owner), pad(recipient)],
			data: toHex(5n, { size: 32 }),
		}
		const client = intercept({
			eth_simulateV1: methodNotFound,
			eth_getTransactionReceipt: async () => ({ status: '0x1', gasUsed: '0x5208', logs: [event] }),
		})
		const result = await tevmSimulate(client, { calls: [{ from: owner, to: recipient }], trace: false })
		expect(result.calls[0]!.logs).toEqual([event])
		expect(result.assetChanges).toEqual([{ type: 'erc20', token: address, from: owner, to: recipient, amount: 5n }])
	})

	it.each([
		{ output: 'bool', returnData: '0x01' },
		{ output: 'bool', returnData: toHex(2n, { size: 32 }) },
		{ output: 'string', returnData: toHex(32n, { size: 32 }) },
	])('preserves a malformed $output result as raw bytes', async ({ output, returnData }) => {
		const client = intercept({
			eth_simulateV1: async () => [{ calls: [{ status: '0x1', gasUsed: '0x5208', returnData }] }],
		})
		const calls = [{ to: recipient, abi: parseAbi([`function read() returns (${output})`]), functionName: 'read' }]
		const result = await tevmSimulate(client, { calls, trace: false })
		expect(result.calls[0]).toMatchObject({ success: true, returnData })
		expect(result.calls[0]).not.toHaveProperty('result')
		expect(result.totalGasUsed).toBe(21_000n)
	})

	it('still rejects a function name missing from the ABI', async () => {
		const calls = [{ to: recipient, data: '0x' as const, abi, functionName: 'missing' }]
		await expect(tevmSimulate(engine, { calls, trace: false })).rejects.toThrow('not found on ABI')
	})

	it('rejects missing snapshot IDs before mutating the node', async () => {
		const before = await chainState()
		const client = intercept({ eth_simulateV1: methodNotFound, evm_snapshot: async () => null })
		await expect(tevmSimulate(client, { calls: [{ to: recipient, value: 4n }] })).rejects.toThrow('no snapshot ID')
		expect(await chainState()).toEqual(before)
		expect(await engine.request({ method: 'eth_getBalance', params: [recipient, 'latest'] })).toBe('0x0')
	})

	it('rejects a false storage override result in fallback', async () => {
		const client = intercept({ eth_simulateV1: methodNotFound, anvil_setStorageAt: async () => false })
		await expect(
			tevmSimulate(client, {
				calls: [{ to: recipient }],
				stateOverride: { [token]: { stateDiff: { '0x0': '0x1' } } },
			}),
		).rejects.toThrow('anvil_setStorageAt rejected override')
	})

	it('rejects odd calldata before making an execution request', async () => {
		const client: RpcClient = { request: () => Promise.reject(new Error('Unexpected RPC')) }
		await expect(tevmSimulate(client, { calls: [{ from: owner, data: '0x1' }] })).rejects.toThrow(TypeError)
	})

	it.each([new Error('offline'), Object.assign(new Error('invalid params'), { code: -32602 })])(
		'propagates fallback RPC errors and rolls back earlier calls ($message)',
		async (failure) => {
			const before = await chainState()
			const client = intercept({
				eth_simulateV1: methodNotFound,
				eth_call: (request) =>
					(request.params as [{ to?: string }])[0].to === outsider ? Promise.reject(failure) : engine.request(request),
			})
			await expect(
				tevmSimulate(client, { calls: [{ to: recipient, value: 5n }, { to: outsider }], trace: false }),
			).rejects.toBe(failure)
			expect(await chainState()).toEqual(before)
			expect(await engine.request({ method: 'eth_getBalance', params: [recipient, 'latest'] })).toBe('0x0')
		},
	)

	it.each([false, null, 1])('rejects unconfirmed snapshot cleanup (%s)', async (reverted) => {
		let snapshot: JsonValue = null
		const client = intercept({
			eth_simulateV1: methodNotFound,
			evm_snapshot: async (request) => {
				snapshot = await engine.request(request)
				return snapshot
			},
			evm_revert: async ({ params }) => {
				expect(params).toEqual([snapshot])
				return reverted
			},
		})
		await expect(tevmSimulate(client, { calls: [{ to: recipient, value: 4n }], trace: false })).rejects.toMatchObject({
			message: expect.stringMatching(/Failed to revert snapshot 0x[\da-f]+/),
			cause: expect.objectContaining({ message: `evm_revert returned ${JSON.stringify(reverted)}` }),
		})
	})

	it('preserves both the simulation error and snapshot cleanup error', async () => {
		const work = Object.assign(new Error('invalid params'), { code: -32602 })
		const cleanup = new Error('offline')
		const client = intercept({
			eth_simulateV1: methodNotFound,
			eth_call: async () => {
				throw work
			},
			evm_revert: async () => {
				throw cleanup
			},
		})
		await expect(tevmSimulate(client, { calls: [{ to: recipient }], trace: false })).rejects.toMatchObject({
			message: expect.stringMatching(/Failed to revert snapshot 0x[\da-f]+/),
			errors: [work, cleanup],
		})
	})

	it.each([
		['V1', () => engine as RpcClient],
		['snapshot fallback', withoutSimulateV1],
	])('normalizes short storage words through %s', async (_name, backend) => {
		const calls = [{ from: owner, to: outsider, value: 0n, gas: 25_000n, data: '0x' as const }]
		const configured = backend()
		const requests: EngineRequest[] = []
		const responses = new Map<string, JsonValue>()
		const client: RpcClient = {
			request: async (request) => {
				requests.push(JSON.parse(JSON.stringify(request)))
				const response = await configured.request(request)
				responses.set(request.method, JSON.parse(JSON.stringify(response)))
				return response
			},
		}
		const stateOverride = { [outsider]: { code: '0x60015460005260206000f3', stateDiff: { '0x1': '0xf' } } }
		const result = await tevmSimulate(client, { calls, stateOverride, trace: false })
		expect(result.calls[0]!.returnData).toBe(toHex(15n, { size: 32 }))
		const slot = toHex(1n, { size: 32 })
		const word = toHex(15n, { size: 32 })
		const transaction = { from: owner, to: outsider, value: '0x0', gas: '0x61a8', data: '0x' }
		if (_name === 'V1') {
			expect(responses.get('eth_simulateV1')).toMatchObject([{ calls: [{ status: '0x1', returnData: word }] }])
			expect(requests[0]).toEqual({
				method: 'eth_simulateV1',
				params: [
					{
						blockStateCalls: [
							{
								calls: [transaction],
								stateOverrides: { [outsider]: { ...stateOverride[outsider], stateDiff: { [slot]: word } } },
							},
						],
						validation: false,
						traceTransfers: true,
					},
					'latest',
				],
			})
		} else {
			expect(responses.get('eth_call')).toBe(word)
			expect(requests).toContainEqual({ method: 'anvil_setStorageAt', params: [outsider, slot, word] })
			expect(requests).toContainEqual({ method: 'eth_call', params: [transaction, 'latest'] })
		}
	})

	it.each([
		[{ balance: '0x01' }, 'Invalid override field balance'],
		[{ balance: '0X0' }, 'Invalid override field balance'],
		[{ nonce: '0x10000000000000000' }, 'Invalid override field nonce'],
		[{ code: '0x1' }, 'Invalid override field code'],
		[{ stateDiff: { '0x1': null } }, 'Invalid storage word'],
		[{ state: {}, stateDiff: {} }, 'Choose state or stateDiff'],
	])('rejects malformed override %# before execution', async (override, message) => {
		const client: RpcClient = { request: () => Promise.reject(new Error('Unexpected RPC')) }
		await expect(
			tevmSimulate(client, { calls: [{ from: owner }], stateOverride: { [token]: override as JsonValue } }),
		).rejects.toThrow(message as string)
	})

	it('requires a sender when the node has no accounts', async () => {
		const client = intercept({ eth_accounts: async () => [] })
		await expect(tevmSimulate(client, { calls: [{ to: recipient }] })).rejects.toThrow('No accounts available')
	})

	it('preserves 32-byte block hashes verbatim as blockTag', async () => {
		const blockHash = `0x0000${'ab'.repeat(30)}` as Hex
		const tags: JsonValue[] = []
		const client = intercept({
			eth_simulateV1: async ({ params }) => {
				tags.push((params as JsonValue[])[1]!)
				return [{ calls: [{ status: '0x1', gasUsed: '0x5208', returnData: '0x', logs: [] }] }]
			},
		})
		await tevmSimulate(client, { calls: [{ to: recipient }], blockTag: blockHash, trace: false })
		expect(tags).toEqual([blockHash])
	})

	it('handles viem-wrapped revert errors and halts in snapshot fallback without crashing', async () => {
		const reverter = '0x0000000000000000000000000000000000000bad'
		await engine.request({ method: 'anvil_setCode', params: [reverter, '0x63deadbeef6000526004601cfd' as Hex] })
		const wrappedRevert = Object.assign(new Error('Unknown RPC error'), {
			name: 'UnknownRpcError',
			cause: Object.assign(new Error('execution reverted'), { code: 3, data: '0xdeadbeef' }),
		})
		const wrappedHalt = Object.assign(new Error('Invalid input'), {
			name: 'InvalidInputRpcError',
			cause: Object.assign(new Error('out of gas'), { code: -32000 }),
		})
		const wrappedNotFound = Object.assign(new Error('Method not found'), {
			cause: Object.assign(new Error('Method not found'), { code: -32601 }),
		})
		let callCount = 0
		const client = intercept({
			eth_simulateV1: () => Promise.reject(wrappedNotFound),
			eth_call: () => Promise.reject(++callCount === 1 ? wrappedRevert : wrappedHalt),
		})
		const result = await tevmSimulate(client, { calls: [{ to: reverter }, { to: recipient }], trace: false })
		expect(result.success).toBe(false)
		expect(result.calls[0]!.error).toEqual({ message: 'execution reverted', data: '0xdeadbeef' })
		expect(result.calls[1]!.error).toEqual({ message: 'out of gas', data: '0x' })
	})

	it('does not misclassify custom error Panic(string) as Solidity Panic(uint256)', async () => {
		const { encodeErrorResult } = await import('viem')
		const customAbi = parseAbi(['function boom()', 'error Panic(string detail)'])
		const customData = encodeErrorResult({ abi: customAbi, errorName: 'Panic', args: ['oops'] })
		const client = intercept({
			eth_simulateV1: async () => [
				{
					calls: [
						{ status: '0x0', gasUsed: '0x5208', error: { code: 3, message: 'execution reverted', data: customData } },
					],
				},
			],
		})
		const result = await tevmSimulate(client, {
			calls: [{ to: token, abi: customAbi, functionName: 'boom' }],
			trace: false,
		})
		expect(result.calls[0]!.error).toMatchObject({ errorName: 'Panic', args: ['oops'] })
		expect(result.calls[0]!.error?.panicCode).toBeUndefined()
	})

	it('rejects empty 0x storage words, duplicate cased override keys, and unpaired abi/functionName/args', async () => {
		const client: RpcClient = { request: () => Promise.reject(new Error('Unexpected RPC')) }
		await expect(
			tevmSimulate(client, {
				calls: [{ from: owner }],
				stateOverride: { [token]: { stateDiff: { '0x1': '0x' } } },
			}),
		).rejects.toThrow('Invalid storage word')
		await expect(
			tevmSimulate(client, {
				calls: [{ from: owner }],
				stateOverride: {
					[token.toLowerCase()]: { balance: '0x1' },
					[token.toUpperCase().replace('0X', '0x')]: { balance: '0x2' },
				},
			}),
		).rejects.toThrow('Duplicate override address')
		await expect(tevmSimulate(client, { calls: [{ from: owner, to: token, abi }] as never })).rejects.toThrow(TypeError)
		await expect(tevmSimulate(client, { calls: [{ from: owner, to: token, args: [1n] }] as never })).rejects.toThrow(
			TypeError,
		)
	})

	it('keeps raw revert data for unknown selectors and rejects malformed overrides', async () => {
		const reverter = '0x0000000000000000000000000000000000000bad'
		await engine.request({ method: 'anvil_setCode', params: [reverter, '0x63deadbeef6000526004601cfd' as Hex] })
		const fallback = withoutSimulateV1()
		const result = await tevmSimulate(fallback, { calls: [{ to: reverter }, { to: recipient, data: '0x' }] })
		expect(result.calls[0]!.error).toEqual({ message: expect.any(String), data: '0xdeadbeef' })
		await expect(
			tevmSimulate(fallback, { calls: [{ to: recipient }], stateOverride: { [recipient]: 1 } }),
		).rejects.toThrow('Expected an account object')
	})
})
