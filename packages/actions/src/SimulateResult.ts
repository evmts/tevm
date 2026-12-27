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
	returnData: Hex
	/** Decoded return value when the supplied ABI matches the return bytes. Otherwise read `returnData`. */
	result?: unknown
	gasUsed: bigint
	/** Events after excluding V1 native transfer markers by address and event shape. */
	logs: SimulateLog[]
	/**
	 * Original event list in backend order when a V1 transfer marker was filtered.
	 * A contract at the reserved address can emit an indistinguishable event.
	 * Use `rawLogs ?? logs` to preserve every log without guessing its origin.
	 */
	rawLogs?: SimulateLog[]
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
