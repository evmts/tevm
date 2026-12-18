import { createZevmEngine, type EngineRequest, type JsonValue, type ZevmEngine } from '@tevm/node'
import { type Address, encodeErrorResult, getAddress, type Hex, parseAbi, toHex } from 'viem'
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
	;[owner, spender] = ((await engine.request({ method: 'eth_accounts' })) as Address[]).map((a) => getAddress(a))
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
})

describe('tevmSimulate tracing', () => {
	const prestate = { pre: { [recipient]: { balance: '0x1' } }, post: { [recipient]: { balance: '0x0' } } }
	const tracing = (extra: Record<string, (request: EngineRequest) => Promise<JsonValue>> = {}) => {
		const seen: string[] = []
		const client = intercept({
			debug_traceCall: async () => {
				seen.push('debug_traceCall')
				return null
			},
			debug_traceTransaction: async ({ params }) => {
				const config = (params as [unknown, { tracer: string }])[1]
				seen.push(config.tracer)
				if (config.tracer === 'prestateTracer') return prestate
				const frame = (await engine.request({ method: 'debug_traceTransaction', params: params! })) as {
					output?: string
				}
				return { type: 'CALL', output: frame.output ?? '0x', calls: [], tracer: seen.length }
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
		expect(result).toEqual(await tevmSimulate(client, { calls, stateOverride, trace: false }))
		expect(result.calls.slice(0, 3).map((call) => call.result)).toEqual([true, true, 15n])
		expect(BigInt(result.calls[3]!.returnData!)).toBe(BigInt(before.block as Hex) + 1n)
		expect(result.calls[4]!.returnData).toBe(result.calls[3]!.returnData)
		expect([result.stateDiff, result.callTrace, seen]).toEqual([null, null, []])
		expect(await chainState()).toEqual(before)
	})

	it('wires traces for each call in the exclusive snapshot fallback', async () => {
		const { client, seen } = tracing({ eth_simulateV1: methodNotFound })
		const before = await chainState()
		const result = await tevmSimulate(client, { calls: approveThenTransferFrom() })
		expect(result.calls.map((call) => call.result)).toEqual([true, true, 15n])
		expect(result.stateDiff).toEqual([prestate, prestate, prestate])
		expect(result.callTrace).toEqual(
			[2, 4, 6].map((tracer, index) => ({ type: 'CALL', output: result.calls[index]!.returnData, calls: [], tracer })),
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

	it.each([false, true])('uses the mined child for logs, output, revert bytes and status (trace %s)', async (trace) => {
		const head = BigInt((await chainState()).block as Hex)
		const abi = parseAbi(['error Denied()', 'function number() returns (uint256)'])
		const data = encodeErrorResult({ abi, errorName: 'Denied' })
		// Revert only in the first child. The second contract logs and returns NUMBER.
		const revert = `0x4360${toHex(head + 1n, { size: 1 }).slice(2)}14600857005b63${data.slice(2)}6000526004601cfd`
		await engine.request({ method: 'anvil_setCode', params: [outsider, revert] })
		await engine.request({ method: 'anvil_setCode', params: [recipient, '0x4360005260206000a060206000f3'] })
		const result = await tevmSimulate(withoutSimulateV1(), {
			calls: [
				{ to: outsider, abi, gas: 100000n },
				{ to: recipient, abi, functionName: 'number' },
			],
			trace,
		})
		const word = toHex(head + 2n, { size: 32 })
		expect(result.calls[0]).toMatchObject({ success: false, returnData: data, error: { data, errorName: 'Denied' } })
		expect(result.calls[0]!.gasUsed).toBeGreaterThan(21000n)
		expect(result.calls[1]).toMatchObject({
			success: true,
			returnData: word,
			result: head + 2n,
			logs: [{ data: word }],
		})
		if (trace) expect(result.calls[1]!.callTrace).toMatchObject({ output: word })
		else expect(result.callTrace).toBeNull()
		expect((await chainState()).block).toBe(toHex(head))
	})

	it.each([false, true])('never attaches parent traces to a V1 child block (override %s)', async (override) => {
		// Store NUMBER in slot zero, then return the same value.
		const code = '0x438060005560005260206000f3'
		const { client, seen } = tracing()
		if (!override) await engine.request({ method: 'anvil_setCode', params: [outsider, code] })
		const head = BigInt((await chainState()).block as Hex)
		const result = await tevmSimulate(client, {
			calls: [{ to: outsider }],
			...(override ? { stateOverride: { [outsider]: { code } } } : {}),
		})
		expect(result.calls[0]).toMatchObject({
			success: true,
			returnData: toHex(head + 1n, { size: 32 }),
			stateDiff: null,
			callTrace: null,
		})
		expect([result.stateDiff, result.callTrace, seen]).toEqual([null, null, []])
	})

	it.each([null, { structLogs: [] }])(
		'keeps supported trace data when another tracer returns %j',
		async (unavailable) => {
			const { client } = tracing({
				eth_simulateV1: methodNotFound,
				debug_traceTransaction: async ({ params }) =>
					(params as [unknown, { tracer: string }])[1].tracer === 'prestateTracer' ? unavailable : { type: 'CALL' },
			})
			const result = await tevmSimulate(client, { calls: [{ to: recipient }] })
			expect(result.stateDiff).toBeNull()
			expect(result.callTrace).toEqual([{ type: 'CALL' }])
		},
	)

	it('keeps a prestate diff when the call tracer rejects', async () => {
		const { client } = tracing({
			eth_simulateV1: methodNotFound,
			debug_traceTransaction: async ({ params }) => {
				if ((params as [unknown, { tracer: string }])[1].tracer === 'prestateTracer') return prestate
				throw new Error('Tracer unavailable')
			},
		})
		const result = await tevmSimulate(client, { calls: [{ to: recipient }] })
		expect(result.stateDiff).toEqual([prestate])
		expect(result.callTrace).toBeNull()
	})

	it('reports unavailable output and omits optional traces when disabled', async () => {
		const withoutTracer = intercept({ eth_simulateV1: methodNotFound, debug_traceTransaction: methodNotFound })
		const degraded = await tevmSimulate(withoutTracer, {
			calls: [{ to: token, abi, functionName: 'inverse', args: [1n] }],
		})
		expect(degraded.calls[0]!.returnData).toBeNull()
		expect(degraded.calls[0]).not.toHaveProperty('result')
		expect([degraded.stateDiff, degraded.calls[0]!.callTrace]).toEqual([null, null])
		const traced = await tevmSimulate(withoutSimulateV1(), { calls: [{ to: recipient }] })
		if (traced.stateDiff !== null) {
			expect(traced.stateDiff).toHaveLength(1)
			expect(traced.calls[0]!.callTrace).toBeTruthy()
		} else {
			expect(traced.calls[0]!.callTrace).toBeNull()
		}
		const { client, seen } = tracing({ eth_simulateV1: methodNotFound })
		const untraced = await tevmSimulate(client, { calls: [{ to: recipient }], trace: false })
		expect([untraced.stateDiff, untraced.callTrace, seen]).toEqual([null, null, ['callTracer']])
	})

	it('ignores backends that answer tracer requests with struct logs', async () => {
		const client = intercept({
			eth_simulateV1: methodNotFound,
			debug_traceTransaction: async () => ({ structLogs: [] }),
		})
		expect((await tevmSimulate(client, { calls: [{ to: recipient }] })).stateDiff).toBeNull()
	})
})

describe('tevmSimulate edge cases', () => {
	it.each([false, true])('stops snapshot impersonation after submission (fails %s)', async (fails) => {
		const requests: EngineRequest[] = []
		const failure = new Error('Submission failed')
		const record = (request: EngineRequest) => {
			requests.push(request)
			if (fails && request.method === 'eth_sendTransaction') return Promise.reject(failure)
			return engine.request(request)
		}
		const client = intercept({
			eth_simulateV1: methodNotFound,
			anvil_impersonateAccount: record,
			eth_sendTransaction: record,
			anvil_stopImpersonatingAccount: record,
			evm_revert: record,
		})
		const simulation = tevmSimulate(client, {
			calls: [{ from: outsider, to: recipient }],
			stateOverride: { [outsider]: { balance: toHex(10n ** 18n) } },
		})
		if (fails) await expect(simulation).rejects.toBe(failure)
		else await expect(simulation).resolves.toMatchObject({ success: true })
		expect(requests).toEqual([
			{ method: 'anvil_impersonateAccount', params: [outsider] },
			{ method: 'eth_sendTransaction', params: [expect.objectContaining({ from: outsider, to: recipient })] },
			{ method: 'anvil_stopImpersonatingAccount', params: [outsider] },
			{ method: 'evm_revert', params: [expect.any(String)] },
		])
	})

	it('requires eth_simulateV1 for historical blocks', async () => {
		await expect(tevmSimulate(withoutSimulateV1(), { calls: [{ to: recipient }], blockTag: '0x0' })).rejects.toThrow(
			'Simulating at block 0x0 requires eth_simulateV1',
		)
	})

	it('rethrows eth_simulateV1 failures other than a missing method', async () => {
		const client = intercept({ eth_simulateV1: () => Promise.reject(new Error('boom')) })
		await expect(tevmSimulate(client, { calls: [{ to: recipient }], trace: false })).rejects.toThrow('boom')
	})

	it('canonicalizes historical block quantities without retracing the parent', async () => {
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
		await expect(tevmSimulate(client, { calls: [{ to: recipient }], blockTag: '0x00' })).resolves.toMatchObject({
			success: true,
		})
		expect(tags).toEqual(['0x0'])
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

	it('keeps raw revert data for unknown selectors and rejects malformed overrides', async () => {
		const reverter = '0x0000000000000000000000000000000000000bad'
		await engine.request({ method: 'anvil_setCode', params: [reverter, '0x63deadbeef6000526004601cfd' as Hex] })
		const fallback = withoutSimulateV1()
		const result = await tevmSimulate(fallback, { calls: [{ to: reverter }, { to: recipient, data: '0x' }] })
		expect(result.calls[0]!.error).toEqual({ message: expect.any(String), data: '0xdeadbeef' })
		expect(result.calls[0]).toMatchObject({ preflight: true, gasUsed: 0n, callTrace: null, stateDiff: null })
		await expect(
			tevmSimulate(fallback, { calls: [{ to: recipient }], stateOverride: { [recipient]: 1 } }),
		).rejects.toThrow('Expected an account object')
	})
})
