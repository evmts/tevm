/** Consensus networks that `@evmts/zevm`'s WASM light client verifies. */
export type ZevmLightNetwork = 'mainnet' | 'sepolia' | 'holesky' | 'hoodi'

/** Sync state reported by `@evmts/zevm`'s WASM light client. Slots are hex quantities. */
export type ZevmLightStatus = {
	status: 'syncing' | 'synced' | 'error'
	/** True once the client verified a finalized header and can answer execution requests. */
	ready: boolean
	network: ZevmLightNetwork
	/** Where the trusted checkpoint came from. */
	checkpointSource: 'explicit' | 'persisted' | 'default'
	lastCheckpoint: `0x${string}`
	optimisticSlot: `0x${string}`
	safeSlot: `0x${string}`
	finalizedSlot: `0x${string}`
}
