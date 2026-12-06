/**
 * Configuration that `@evmts/zevm`'s `NativeNode` parses as JSON. `@evmts/zevm@0.1.0` accepts only
 * `chain_id` and rejects every other field.
 */
export type NativeNodeConfig = {
	chain_id?: number
	hardfork?: string
	enable_eip8141?: boolean
	enable_pq_precompiles?: boolean
	datadir?: string
	storage_engine?: 'flat_lsm' | 'legacy_disk'
	cache_mb?: number
	history_retention?: number
	era1_dir?: string
	genesis_alloc_path?: string
	allow_engine_methods?: boolean
}

/**
 * One `@evmts/zevm` `NativeNode` instance. `rpcAsync`, when present, dispatches off the JavaScript
 * thread, so a fork request does not block the event loop.
 */
export type NativeNode = {
	rpc: (json: string) => string | null
	rpcAsync?: (json: string) => Promise<string | null>
	close: () => void
}

/** The `NativeNode` class exported by `@evmts/zevm`. */
export type NativeNodeConstructor = new (config: NativeNodeConfig) => NativeNode

/** The part of `node:module` that loads `@evmts/zevm`. */
export type NodeModule = { createRequire?: (filename: string) => (id: string) => { NativeNode: NativeNodeConstructor } }
