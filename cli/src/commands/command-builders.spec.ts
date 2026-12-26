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
import { buildSetAccountParams, options as setAccountOptions } from './setAccount.js'
import { buildSetCodeParams } from './setCode.js'
import { buildSetNonceParams } from './setNonce.js'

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
		'requires every written value in a direct run %o',
		(direct) => {
			const address = '0x0000000000000000000000000000000000000001'
			expect(() => buildSetCodeParams({ ...direct, address })).toThrow('Missing required option --bytecode')
			expect(() => buildSetCodeParams({ ...direct, bytecode: '0x00' })).toThrow('Missing required option --address')
			expect(() => buildSetNonceParams({ ...direct, address })).toThrow('Missing required option --nonce')
			expect(() => buildSetNonceParams({ ...direct, nonce: 0 })).toThrow('Missing required option --address')
			expect(() => buildSendRawTransactionParams(direct)).toThrow('Missing required option --serialized-transaction')

			expect(buildSetCodeParams({ ...direct, address, bytecode: '0x' })).toEqual({ address, bytecode: '0x' })
			expect(buildSetNonceParams({ ...direct, address, nonce: 0 })).toEqual({ address, nonce: 0 })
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
			expect(() => buildEventFilterParams(direct)).toThrow('Missing required option --address')
			expect(() => buildContractEventFilterParams(direct)).toThrow('Missing required option --address')

			expect(buildEstimateGasParams({ ...direct, to: address })).toMatchObject({ to: address, data: '0x' })
			expect(buildCreateAccessListParams({ ...direct, to: address })).toEqual({ to: address })
			expect(buildSimulateCallsParams({ ...direct, calls: `[{"to":"${address}"}]` })['calls']).toEqual([
				{ to: address },
			])
			expect(buildEventFilterParams({ ...direct, address })).toMatchObject({ address })
			expect(buildContractEventFilterParams({ ...direct, address })).toMatchObject({ address })
			// An explicit empty address still matches every contract.
			expect(buildEventFilterParams({ ...direct, address: '' })).not.toHaveProperty('address')
			expect(buildContractEventFilterParams({ ...direct, address: '' })).not.toHaveProperty('address')
		},
	)

	it('still fills the interactive editor with placeholders', () => {
		const zero = '0x0000000000000000000000000000000000000000'
		expect(buildEstimateGasParams({})['to']).toBe(zero)
		expect(buildEventFilterParams({})['address']).toBe(zero)
		expect(buildContractEventFilterParams({})['address']).toBe(zero)
		expect(buildCreateAccessListParams({})['to']).toBe('0x70997970c51812dc3a010c7d01b50e0d17dc79c8')
		expect(buildSimulateCallsParams({})['calls']).toHaveLength(2)
		expect(buildSetCodeParams({}).bytecode).toMatch(/^0x6080/)
		expect(buildSetNonceParams({}).nonce).toBe(1)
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
