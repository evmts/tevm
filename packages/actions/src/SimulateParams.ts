import type { JsonValue } from '@tevm/node'
import type { Abi, Address, Hex } from 'viem'

/**
 * A raw or ABI-encoded call. `from` defaults to the node's first account.
 */
export type SimulateCall = {
	to?: Address
	from?: Address
	data?: Hex
	value?: bigint
	gas?: bigint
	abi?: Abi
	functionName?: string
	args?: readonly unknown[]
}

/** Simulate ordered calls whose writes are visible to later calls. */
export type SimulateParams = {
	/** Calls in execution order. */
	calls: readonly SimulateCall[]
	/**
	 * Block to simulate on. Defaults to `'latest'`. Backends without `eth_simulateV1` use a reverted-snapshot
	 * fallback that supports only `'latest'`, requires exclusive node access, and charges senders gas.
	 */
	blockTag?: string
	/** Account overrides before the first call. Full storage replacement with `state` requires V1. */
	stateOverride?: Record<string, JsonValue>
	/**
	 * Include transaction diffs and call traces. Even when disabled, the snapshot fallback requests
	 * the top call frame to retrieve mined output. Defaults to `true`. Traces are `null` for
	 * all `eth_simulateV1` calls (the simulated child block cannot be retraced at its parent) or when the backend lacks tracer support.
	 */
	trace?: boolean
}
