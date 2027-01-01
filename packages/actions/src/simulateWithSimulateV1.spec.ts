import type { JsonValue } from '@tevm/node'
import { describe, expect, it } from 'vitest'
import { simulateWithSimulateV1 } from './simulateWithSimulateV1.js'

const from = '0x0000000000000000000000000000000000000001'

function simulate(bytes: JsonValue | undefined, status = '0x1') {
	const call: Record<string, JsonValue> = { status, gasUsed: '0x5' }
	if (bytes !== undefined) call['returnData'] = bytes
	const response = [{ calls: [call] }]
	expect(JSON.parse(JSON.stringify(response))).toEqual(response)
	return simulateWithSimulateV1(
		{
			request: async (request) => {
				expect(request).toEqual({
					method: 'eth_simulateV1',
					params: [{ blockStateCalls: [{ calls: [{ from }] }], validation: false, traceTransfers: true }, 'latest'],
				})
				return response
			},
		},
		[{ from }],
		'latest',
	)
}

describe('eth_simulateV1 return data', () => {
	it.each(['0x1', '0xzz', '1234', '', null, 1])('rejects malformed successful bytes %j', async (bytes) => {
		await expect(simulate(bytes)).rejects.toThrow('Invalid eth_simulateV1 return data')
	})

	it.each([undefined, '0x', '0xdeadbeef'])('preserves successful bytes %j', async (bytes) => {
		expect(await simulate(bytes)).toMatchObject([{ success: true, returnData: bytes ?? '0x' }])
	})

	it.each([
		['0x1', '0x'],
		['0xdeadbeef', '0xdeadbeef'],
	])('uses failed call bytes %s as a fallback for missing error data', async (bytes, data) => {
		expect(await simulate(bytes, '0x0')).toMatchObject([{ success: false, returnData: data, error: { data } }])
	})
})
