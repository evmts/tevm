import type { EngineRequest, JsonValue } from '@tevm/node'
import { describe, expect, it } from 'vitest'
import { tevmSimulate } from './index.js'

const from = '0x000000000000000000000000000000000000abcd'
const to = '0x0000000000000000000000000000000000000123'
const calls = [{ from, to }] as const
const stateOverride = { [to]: { code: '0x4360005500' } }
const result = { status: '0x1', returnData: '0x', gasUsed: '0x5208' }
const diff = (height: string) => ({ pre: {}, post: { [to]: { storage: { '0x0': height } } } })
const sameExecution = { stateDiff: diff('0x2'), callTrace: { type: 'CALL', output: '0x' } }

describe('simulation inspection provenance', () => {
	it('never credits a parent-height write to a child call with identical empty output', async () => {
		const methods: string[] = []
		const request = async ({ method }: EngineRequest) => {
			methods.push(method)
			if (method === 'eth_simulateV1') return [{ calls: [result] }]
			return methods.length === 2 ? diff('0x1') : { type: 'CALL', output: '0x' }
		}
		const simulation = await tevmSimulate({ request }, { calls, stateOverride })
		expect(simulation.calls[0]).toMatchObject({ returnData: '0x', stateDiff: null, callTrace: null })
		expect(simulation.stateDiff).toBeNull()
		expect(methods).toEqual(['eth_simulateV1'])
	})

	it('links inline data and peak gas to this invocation only', async () => {
		const seen: EngineRequest[] = []
		const request = async (params: EngineRequest) => {
			seen.push(params)
			return [{ calls: [{ ...result, maxUsedGas: '0x6000', zevmInspection: sameExecution }] }]
		}
		const a = await tevmSimulate({ request }, { calls, stateOverride })
		const b = await tevmSimulate({ request }, { calls, stateOverride })
		expect(seen).toHaveLength(2)
		expect(seen[0]?.params).toMatchObject([{ zevmTrace: true }, 'latest'])
		expect(a.executionId).toBeTruthy()
		expect(a.executionId).not.toEqual(b.executionId)
		expect(a.calls[0]).toMatchObject({
			...sameExecution,
			inspection: { source: 'simulation', executionId: a.executionId },
			maxUsedGas: 24576n,
		})
		expect(a.totalGasUsed).toEqual(21000n)
		expect(a.stateDiff).toEqual([diff('0x2')])
		expect(a.callTrace).toEqual([sameExecution.callTrace])
	})

	it('retries only a rejected extension and ignores unsolicited inspection fields', async () => {
		const seen: EngineRequest[] = []
		const request = async (params: EngineRequest): Promise<JsonValue> => {
			seen.push(params)
			if (seen.length === 1) throw Object.assign(new Error('invalid params'), { code: -32602 })
			return [{ calls: [{ ...result, zevmInspection: sameExecution }] }]
		}
		const a = await tevmSimulate({ request }, { calls })
		expect(seen[0]?.params).toMatchObject([{ zevmTrace: true }, 'latest'])
		expect(seen[1]?.params).toMatchObject([{ traceTransfers: true }, 'latest'])
		expect(JSON.stringify(seen[1])).not.toContain('zevmTrace')
		expect(a.calls[0]?.inspection).toBeNull()
		expect(a.stateDiff).toBeNull()
		expect(a.calls[0]?.maxUsedGas).toBeUndefined()
	})

	it('does not retry a missing historical block or request debug data', async () => {
		const seen: string[] = []
		const request = async ({ method }: EngineRequest): Promise<JsonValue> => {
			seen.push(method)
			throw Object.assign(new Error('ForkBlockUnavailable'), { code: -32016 })
		}
		await expect(tevmSimulate({ request }, { calls })).rejects.toMatchObject({ code: -32016 })
		expect(seen).toEqual(['eth_simulateV1'])
	})

	it('ignores unsolicited data when inspection is disabled', async () => {
		const request = async () => [{ calls: [{ ...result, zevmInspection: sameExecution }] }]
		const a = await tevmSimulate({ request }, { calls, trace: false })
		expect(a.calls[0]).toMatchObject({ inspection: null, stateDiff: null, callTrace: null })
	})

	it('keeps a VM execution failure in its original bundle position', async () => {
		const error = { code: -32015, message: 'vm execution error: invalid 0xFE opcode' }
		const request = async () => [{ calls: [{ ...result, status: '0x0', error }, result] }]
		const a = await tevmSimulate({ request }, { calls: [...calls, ...calls] })
		expect(a.calls).toMatchObject([{ success: false, error: { message: error.message } }, { success: true }])
	})
})
