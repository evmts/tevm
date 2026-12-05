import type { ZevmLightNetwork } from './ZevmLightStatus.js'
import type { ZevmWasmSource } from './ZevmWasmOptions.js'

/**
 * Options for `@evmts/zevm`'s consensus-verifying WebAssembly light client.
 * Requires `@evmts/zevm` >= 0.2.0.
 */
export type ZevmLightClientOptions = {
	/** Consensus network to verify. Defaults to `'mainnet'`. */
	network?: ZevmLightNetwork
	/** Beacon API endpoint: a URL, a comma-separated list, or an ordered array of up to eight URLs. */
	consensusRpcUrl: string | readonly string[]
	/** Execution JSON-RPC endpoint: a URL, a comma-separated list, or an ordered array of up to eight URLs. */
	executionRpcUrl: string | readonly string[]
	/** Trusted 32-byte beacon block root to sync from. Defaults to a persisted or built-in checkpoint. */
	checkpoint?: `0x${string}`
	/** `fetch` implementation for `zevm-light.wasm` and every upstream request. Defaults to `globalThis.fetch`. */
	fetch?: typeof globalThis.fetch
	/** Pre-loaded `zevm-light.wasm` (or `zevm.wasm`) bytes or module. Defaults to `zevm-light.wasm` next to `@evmts/zevm/browser`. */
	wasm?: ZevmWasmSource
	/** Run `sync()` before the backend is returned. Defaults to `true`. */
	autoSync?: boolean
}
