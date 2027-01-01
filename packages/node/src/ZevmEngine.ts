import type { ConsoleLogHandler } from './ConsoleLogHandler.js'
import type { EngineEventEmitter } from './EngineEventEmitter.js'
import type { ZevmEngineEvents } from './ZevmEngineEvents.js'
import type { ZevmWasmSource } from './ZevmWasmOptions.js'

/** JSON values accepted by the native wire protocol. BigInts must be quantities. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

/** An EIP-1193 request sent to the native node. */
export type EngineRequest = { method: string; params?: readonly JsonValue[] | { readonly [key: string]: JsonValue } }

/**
 * Minimal pluggable JSON-RPC backend for a ZEVM engine.
 * Implement this to plug a WASM-based EVM, ZEVM WASM build, or custom JSON-RPC runtime
 * into TEVM without loading native `@evmts/zevm` Node-API bindings.
 */
export type ZevmBackend = {
	/** Process a raw JSON-RPC 2.0 string (single, batch, or notification) and return the JSON response or null. */
	rpc: (json: string) => string | null | Promise<string | null>
	/** Release backend resources (native handle, WASM instance, worker, etc.). */
	close: () => void | Promise<void>
}

/** Persistent full-client disk storage engine supported by native `@evmts/zevm` >= 0.3.0. */
export type ZevmStorageEngine = 'flat_lsm' | 'legacy_disk'

/** Engine configuration. Each engine owns independent state. */
export type ZevmEngineOptions = {
	/**
	 * Native RPC scheduling. The default ('async') uses the addon's worker pool when available.
	 * Choose 'sync' only in a dedicated test worker with short, local in-memory calls. A call
	 * blocks the JS thread until it finishes. Do not use with network requests or shared servers.
	 * The public API still returns promises, serializes requests and drains the queue on close.
	 * Sync requires the built-in native backend without a configured fork or disk storage.
	 */
	nativeDispatch?: 'async' | 'sync'
	/**
	 * Unsigned safe integer chain ID. Defaults to `common.id`, then 31337.
	 * With an injected `backend`, initialization fails when the backend's `eth_chainId` differs.
	 */
	chainId?: number
	/** Chain definition whose `id` supplies the chain ID. A `chainId` that differs from `common.id` throws. */
	common?: { id: number }
	/**
	 * Optional execution hardfork selector (e.g. `'osaka'`, `'amsterdam'`, `'bogota'`).
	 * Selecting `'bogota'` (alias `'hegota'`) enables EIP-8141 Frame Transaction rules by default.
	 * Omit to follow the backend's chain defaults and activation schedule, even when
	 * post-quantum flags are supplied.
	 */
	hardfork?: 'osaka' | 'amsterdam' | 'bogota' | (string & {})
	/**
	 * Optional post-quantum execution configuration for EIP-8141 Frame Transactions and
	 * opt-in PQ precompiles (`0x0200`–`0x0204`).
	 */
	postQuantum?: {
		enableEip8141?: boolean
		enablePqPrecompiles?: boolean
	}
	/** Automine defaults to true. Interval is whole seconds; zero disables the timer. */
	mining?: { auto?: boolean; interval?: number }
	/**
	 * Fork upstream state. A height alone can resolve to another block after a reorg.
	 * Set `blockHash` to a 32-byte 0x-prefixed hash for strict historical replay. If provided,
	 * `blockNumber` must match. Initialization fails unless ZEVM confirms the requested pin.
	 * An injected backend must already have the requested hash pinned. The SDK will not reset it.
	 * Native on-disk fork caching with `cacheDir` requires `@evmts/zevm` >= 0.2.0.
	 */
	fork?: { url: string; blockNumber?: number; blockHash?: string; cacheDir?: string }
	/**
	 * `fetch` implementation forwarded to the `@evmts/zevm/browser` WASM backend for loading
	 * `zevm.wasm` and for upstream requests. Ignored by the native and injected backends.
	 */
	fetch?: typeof globalThis.fetch
	/**
	 * Optional pluggable JSON-RPC backend (such as a custom WASM EVM or worker bridge).
	 * Mutually exclusive with `wasm`. When both `backend` and `wasm` are omitted, Node.js, Bun and Deno
	 * load `@evmts/zevm`'s native Node-API addon and browsers/edge hosts automatically load
	 * `@evmts/zevm/browser`'s compiled WebAssembly reactor.
	 */
	backend?: ZevmBackend
	/**
	 * Control `@evmts/zevm`'s built-in WebAssembly backend.
	 * - `true`: force the `@evmts/zevm/browser` WASM reactor (auto-fetching `./zevm.wasm` in browsers/workers).
	 * - `ArrayBuffer | ArrayBufferView | WebAssembly.Module`: force the WASM reactor using the provided bytes or module
	 *   (works in browsers, workers, Deno, Bun, and Node.js).
	 * - `false`: disable automatic WASM fallback outside Node.js (requires native addon or explicit `backend`).
	 * Mutually exclusive with `backend`.
	 */
	wasm?: boolean | ZevmWasmSource
	/**
	 * Persistent full-client data directory (native Node-API only; rejected by WASM).
	 * Pair with `storageEngine: 'flat_lsm'` for Nethermind-style FlatDB + PathTrie + NativeFlatKv LSM storage.
	 */
	datadir?: string
	/** Disk storage engine for `datadir` (`'flat_lsm'` or `'legacy_disk'`). */
	storageEngine?: ZevmStorageEngine
	/** Bounded RAM cache budget in MiB for `'flat_lsm'` (minimum 16). */
	cacheMb?: number
	/** Number of blocks of reverse historical state retained behind persisted head. */
	historyRetention?: number
	/** Optional directory of pre-Merge `.era1` archives to import on startup. */
	era1Dir?: string
	/** Optional custom genesis allocation JSON path. */
	genesisAllocPath?: string
	/** Enable Consensus Layer `engine_*` JSON-RPC methods on this node. */
	allowEngineMethods?: boolean
	/**
	 * Print Hardhat `console.log` output from Solidity. `true` writes each message with
	 * `console.info`; a function receives each message instead. Messages are drained after
	 * `eth_call`, `eth_estimateGas`, `eth_sendTransaction`, `eth_sendRawTransaction`,
	 * `eth_simulateV1`, `evm_mine`, `anvil_mine` and `hardhat_mine`, including failed calls.
	 * Messages are also emitted as `consoleLog` events. Disabled by default.
	 * A backend without `tevm_drainConsoleLogs` produces no messages. A drain failure or a throwing
	 * handler is emitted as an `error` event and never changes the RPC result.
	 */
	consoleLog?: boolean | ConsoleLogHandler
}

/** Resolved post-quantum hardfork and feature flag configuration for an engine. */
export type ResolvedPostQuantumConfig = {
	/** Normalized selector, or 'auto' when the backend chooses the active hardfork. */
	readonly hardfork: string
	readonly enableEip8141: boolean
	readonly enablePqPrecompiles: boolean
}

/**
 * Serialized access to a ZEVM or pluggable WASM JSON-RPC dispatcher.
 * `request` returns an RPC result or throws a structured error. `rpc` accepts
 * raw JSON, including batches and notifications, and returns the wire response.
 * Events: `request`, `response`, `rpcComplete`, `block`, `consoleLog` (when enabled), `error`, `close`.
 * Close releases backend state.
 * `events` is a zero-dependency emitter, not a `node:events` `EventEmitter`.
 */
export type ZevmEngine = {
	events: EngineEventEmitter<ZevmEngineEvents>
	readonly postQuantum: ResolvedPostQuantumConfig
	ready: () => Promise<void>
	/**
	 * Submit a request with the method and parameters it has at call time.
	 * @param request - The JSON-RPC method and parameters.
	 * @returns The backend's JSON-RPC result. A successful response event carries the captured request.
	 */
	request: (request: EngineRequest) => Promise<JsonValue>
	/** Return the raw wire response, or null for valid notifications. The native backend replies to malformed request objects with an error. */
	rpc: (json: string) => Promise<string | null>
	close: () => Promise<void>
}
