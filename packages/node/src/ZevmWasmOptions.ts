import type { ZevmEngineOptions } from './ZevmEngine.js'

/**
 * Binary or compiled WebAssembly input accepted by `@evmts/zevm/browser`.
 */
export type ZevmWasmSource = ArrayBuffer | ArrayBufferView | WebAssembly.Module

/**
 * Options for instantiating `@evmts/zevm`'s compiled WebAssembly backend.
 */
export type ZevmWasmOptions = {
	/**
	 * Positive unsigned safe integer chain ID. Defaults to `31337`.
	 */
	chainId?: number
	/**
	 * Optional pre-loaded `zevm.wasm` binary (`ArrayBuffer`, `TypedArray`, or compiled `WebAssembly.Module`).
	 * When omitted in a browser or worker, `@evmts/zevm/browser` fetches `./zevm.wasm` relative to its module URL.
	 */
	wasm?: ZevmWasmSource
	/**
	 * Fork upstream state in the constructor when supported, or through `anvil_reset` otherwise.
	 * Hash-pinned forks always use reset on a new reactor and verify the pin before returning.
	 */
	fork?: ZevmEngineOptions['fork']
	/**
	 * `fetch` implementation for loading `zevm.wasm` and for upstream fork requests. Forwarded to
	 * `@evmts/zevm/browser`. Requires its custom fetch capability.
	 */
	fetch?: typeof globalThis.fetch
	/**
	 * Execution hardfork. Requires the WASM backend's hardfork capability.
	 */
	hardfork?: ZevmEngineOptions['hardfork']
	/**
	 * Post-quantum execution options. Requires the WASM backend's post-quantum capability.
	 */
	postQuantum?: ZevmEngineOptions['postQuantum']
}
