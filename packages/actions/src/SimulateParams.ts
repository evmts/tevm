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
	 * Request inline inspection for single-call V1 simulations (default true). Unsupported engines
	 * return null. Use 'replay' to run two independent debug calls for diagnostic purposes only.
	 */
	trace?: boolean | 'replay'
}
