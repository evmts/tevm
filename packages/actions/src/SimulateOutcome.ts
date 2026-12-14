import type { JsonValue } from '@tevm/node'
import type { Address, Hex } from 'viem'
import type { SimulateLog } from './SimulateResult.js'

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
	/** Return or revert bytes. Null when the mined transaction cannot be traced. */
	returnData: Hex | null
	/** True if the snapshot fallback rejected the preflight and did not submit the call. */
	preflight?: true
	gasUsed: bigint
	logs: SimulateLog[]
	error?: { message: string; data: Hex }
	stateDiff: JsonValue | null
	callTrace: JsonValue | null
}
