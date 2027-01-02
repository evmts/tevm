import { describe, expect, it } from 'vitest'
import { buildCreateAccessListParams, options as createAccessListOptions } from './action/createAccessList.js'
import { buildSendRawTransactionParams } from './action/sendRawTransaction.js'
import { buildSimulateCallsParams, options as simulateCallsOptions } from './action/simulateCalls.js'
import {
	buildContractEventFilterParams,
	options as createContractEventFilterOptions,
} from './createContractEventFilter.js'
import { buildEventFilterParams, options as createEventFilterOptions } from './createEventFilter.js'
import { options as deployOptions } from './deploy.js'
import { buildEstimateGasParams, options as estimateGasOptions } from './estimateGas.js'
import { buildMineParams, options as mineOptions } from './mine.js'
import { buildMulticallParams, options as multicallOptions } from './multicall.js'
import { buildReadContractParams } from './readContract.js'
import { formatRpcUrl } from './serve.js'
import { buildSetAccountParams, options as setAccountOptions } from './setAccount.js'

describe('CLI command Zod schemas and parameter builders', () => {
	it('accepts CLI string quantities in estimateGas and maps from -> account without default gas cap (CLI-02)', () => {
		const parsed = estimateGasOptions.safeParse({
			to: '0x4200000000000000000000000000000000000006',
			from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
			value: '1000000000000000000',
			gas: '250000',
			maxFeePerGas: '2000000000',
			maxPriorityFeePerGas: '1000000000',
			gasPrice: '1000000000',
			local: true,
		})
		expect(parsed.success).toBe(true)

		const params = buildEstimateGasParams(parsed.data as Record<string, unknown>)
		expect(params['account']).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
		expect(params['from']).toBeUndefined()
		expect(params['value']).toBe(1000000000000000000n)
		expect(params['gas']).toBe(250000n)
		expect(params['maxFeePerGas']).toBe(2000000000n)
		expect(params['maxPriorityFeePerGas']).toBe(1000000000n)
		// EIP-1559 fields must suppress legacy gasPrice
		expect(params['gasPrice']).toBeUndefined()

		// Default estimate-gas must not inject a 100k gas cap or legacy gasPrice
		const minimal = buildEstimateGasParams({ to: '0x4200000000000000000000000000000000000006' })
		expect(minimal['gas']).toBeUndefined()
		expect(minimal['gasPrice']).toBeUndefined()
	})

	it('accepts JSON string --state-diff in setAccount schema and builds storage map (CLI-02)', () => {
		const parsed = setAccountOptions.safeParse({
			address: '0x0000000000000000000000000000000000000001',
			balance: '1000',
			nonce: '5',
			stateDiff: '{"0x0000000000000000000000000000000000000000000000000000000000000000":"0x01"}',
			local: true,
		})
		expect(parsed.success).toBe(true)
		const params = buildSetAccountParams(parsed.data as Record<string, unknown>)
		expect(params.balance).toBe(1000n)
		expect(params.nonce).toBe(5n)
		expect(params.storage).toEqual({
			'0x0000000000000000000000000000000000000000000000000000000000000000': '0x01',
		})
		expect(() => buildSetAccountParams({ address: '0x01', state: '{}' })).toThrow(/--state-diff/)
	})

	it('coerces decimal string TEVM_BLOCK_COUNT / TEVM_INTERVAL to safe numbers in mine (CLI-03)', () => {
		expect(mineOptions.safeParse({ blockCount: 5, interval: 12, local: true }).success).toBe(true)
		expect(buildMineParams({ blockCount: '10', interval: '3' })).toEqual({ blocks: 10, interval: 3 })
		expect(() => buildMineParams({ blockCount: 'not-a-number' })).toThrow(/Invalid blockCount/)
	})

	it('passes Viem event object shape in createEventFilter and throws on invalid ABI/block in createContractEventFilter (CLI-07)', () => {
		expect(createEventFilterOptions.safeParse({ local: true }).success).toBe(true)
		const filterParams = buildEventFilterParams({
			address: '0x0000000000000000000000000000000000000001',
			fromBlock: '10',
			toBlock: 'latest',
		})
		expect(filterParams['event']).toMatchObject({ type: 'event', name: 'Transfer' })
		expect(filterParams['abi']).toBeUndefined()
		expect(filterParams['eventName']).toBeUndefined()
		expect(filterParams['fromBlock']).toBe(10n)
		expect(filterParams['toBlock']).toBe('latest')

		expect(createContractEventFilterOptions.safeParse({ local: true }).success).toBe(true)
		expect(() => buildContractEventFilterParams({ abi: '{not-json' })).toThrow(/Invalid ABI JSON/)
		expect(() => buildContractEventFilterParams({ args: '{"not":"array"}' })).toThrow(/JSON array/)
		expect(() => buildContractEventFilterParams({ fromBlock: 'bogus' })).toThrow(/Invalid block identifier/)
	})

	it('omits to and data from deploy options schema (CC-03)', () => {
		const shape = deployOptions.shape
		expect('bytecode' in shape).toBe(true)
		expect('to' in shape).toBe(false)
		expect('data' in shape).toBe(false)
	})

	it.each([{ run: true }, { json: true }, { embedded: true }])(
		'requires the signed transaction in a direct run %o',
		(direct) => {
			expect(() => buildSendRawTransactionParams(direct)).toThrow('Missing required option --serialized-transaction')

			expect(buildSendRawTransactionParams({ ...direct, serializedTransaction: '0x02' })).toEqual({
				serializedTransaction: '0x02',
			})
		},
	)

	it.each([{ run: true }, { json: true }, { embedded: true }])(
		'requires the queried target in a direct run %o',
		(direct) => {
			const address = '0x0000000000000000000000000000000000000001'
			expect(() => buildEstimateGasParams({ ...direct, data: '0x00' })).toThrow('Missing required option --to')
			expect(() => buildCreateAccessListParams({ ...direct, data: '0x00' })).toThrow('Missing required option --to')
			expect(() => buildSimulateCallsParams({ ...direct, account: address })).toThrow('Missing required option --calls')
			expect(() => buildMulticallParams(direct)).toThrow('Missing required option --contracts')

			expect(buildMulticallParams({ ...direct, contracts: '[]' })).toEqual({ contracts: [] })
			expect(buildEstimateGasParams({ ...direct, to: address })).toMatchObject({ to: address, data: '0x' })
			expect(buildCreateAccessListParams({ ...direct, to: address })).toEqual({ to: address })
			expect(buildSimulateCallsParams({ ...direct, calls: `[{"to":"${address}"}]` })['calls']).toEqual([
				{ to: address },
			])
		},
	)

	it('still fills the interactive editor with placeholders', () => {
		expect(buildEstimateGasParams({})['to']).toBe('0x0000000000000000000000000000000000000000')
		expect(buildCreateAccessListParams({})).toEqual({
			account: '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266',
			data: '0xdeadbeef',
			to: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8',
		})
		expect(buildMulticallParams({})).toEqual({ contracts: [] })
		expect(buildSimulateCallsParams({})['calls']).toHaveLength(2)
		expect(buildSendRawTransactionParams({}).serializedTransaction).toMatch(/^0x02/)
	})

	it('defaults simulateCalls traceAssetChanges to true and validates numeric values strictly', () => {
		const parsed = simulateCallsOptions.parse({})
		expect(parsed.traceAssetChanges).toBe(true)
		expect(parsed.traceTransfers).toBe(false)

		const params = buildSimulateCallsParams({ calls: '[{"to":"0x1","value":"100"}]' })
		expect((params['calls'] as Array<{ value: bigint }>)[0]?.value).toBe(100n)
		expect(() => buildSimulateCallsParams({ calls: '[{"to":"0x1","value":"bad"}]' })).toThrow(
			/Invalid calls\[0\]\.value/,
		)
	})

	it('validates createAccessList numeric flags and multicall options cleanly', () => {
		expect(createAccessListOptions.safeParse({ local: true }).success).toBe(true)
		expect(
			buildCreateAccessListParams({
				to: '0x1',
				value: '50',
				maxFeePerGas: '100',
			}),
		).toMatchObject({ to: '0x1', value: 50n, maxFeePerGas: 100n })
		expect(() => buildCreateAccessListParams({ gasPrice: 'bad' })).toThrow(/Invalid gasPrice/)

		expect(multicallOptions.parse({}).allowFailure).toBe(false)
		expect(buildMulticallParams({ contracts: '[{"address":"0x1","functionName":"totalSupply"}]' })).toMatchObject({
			contracts: [expect.objectContaining({ address: '0x1', functionName: 'totalSupply' })],
		})
	})
})

it.each([
	['123', { blockNumber: 123n }],
	['0x0', { blockNumber: 0n }],
	['latest', { blockTag: 'latest' }],
	['finalized', { blockTag: 'finalized' }],
] as const)('translates --block-tag %s to viem block options', (blockTag, expected) => {
	for (const build of [buildEstimateGasParams, buildReadContractParams]) {
		const params = build({ blockTag })
		expect(params).toMatchObject(expected)
		expect(params).not.toHaveProperty('blockNumber' in expected ? 'blockTag' : 'blockNumber')
		expect(() => build({ blockTag: '-1' })).toThrow('Invalid block identifier')
	}
})

it.each(['::1', '127.0.0.1', 'localhost'])('formats the bound RPC URL for %s', (host) => {
	const url = new URL(formatRpcUrl(host, 9123))
	expect(url.hostname).toBe(host === '::1' ? '[::1]' : host)
	expect(url.port).toBe('9123')
})
