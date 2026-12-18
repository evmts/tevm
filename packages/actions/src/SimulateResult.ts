import type { JsonValue } from '@tevm/node'
import type { Address, Hex } from 'viem'

/** An event log emitted by a simulated call. */
export type SimulateLog = { address: Address; topics: Hex[]; data: Hex }

/** Decoded revert with optional reason or panic code. */
export type SimulateRevert = {
	message: string
	/** Raw revert data, or `0x` when the backend returned none. */
	data: Hex
	errorName?: string
	args?: readonly unknown[]
	reason?: string
	panicCode?: bigint
}

/** Asset movement from a transfer log or native call value. */
export type AssetChange = {
	type: 'native' | 'erc20' | 'erc721'
	/** Token contract; absent for native value. */
	token?: Address
	from: Address
	to: Address
	amount?: bigint
	tokenId?: bigint
}

/** Decoded call result or revert details. */
export type SimulateCallResult = {
	success: boolean
	/** Return or revert bytes. Null when the mined transaction cannot be traced. */
	returnData: Hex | null
	/** True if the snapshot fallback rejected the preflight and did not submit the call. */
	preflight?: true
	/** Decoded return value when the call supplied `abi` and `functionName`. */
	result?: unknown
	gasUsed: bigint
	logs: SimulateLog[]
	error?: SimulateRevert
	/** `prestateTracer` output with `diffMode: true`, or `null` when the backend cannot trace. */
	stateDiff: JsonValue | null
	/** `callTracer` output, or `null` when the backend cannot trace. */
	callTrace: JsonValue | null
}

/** Simulation results, transfers, traces, and total gas. */
export type SimulateResult = {
	/** True when every call succeeded. */
	success: boolean
	calls: SimulateCallResult[]
	assetChanges: AssetChange[]
	/** Per-call state diffs, or `null` when no call was traced. */
	stateDiff: (JsonValue | null)[] | null
	/** Per-call call traces, or `null` when no call was traced. */
	callTrace: (JsonValue | null)[] | null
	totalGasUsed: bigint
}
