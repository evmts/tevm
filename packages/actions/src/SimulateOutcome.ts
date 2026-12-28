import type { JsonValue } from '@tevm/node'
import type { Address, Hex } from 'viem'
import type { SimulateInspection, SimulateLog } from './SimulateResult.js'

/** A simulation call with its sender and calldata resolved. */
export type PreparedCall = {
	from: Address
	to?: Address
	data?: Hex
	value?: bigint
	gas?: bigint
}

/** Raw outcome from a simulation backend. */
export type SimulateOutcome = {
	success: boolean
	returnData: Hex
	gasUsed: bigint
	maxUsedGas?: bigint
	inspection: SimulateInspection | null
	logs: SimulateLog[]
	error?: { message: string; data: Hex }
	stateDiff: JsonValue | null
	callTrace: JsonValue | null
}
