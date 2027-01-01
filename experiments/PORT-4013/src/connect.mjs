import { createWasmBackend } from '@evmts/zevm/browser'

/** Connect to the WebAssembly engine, the one browsers run. `wasm` is optional in a browser. */
export const wasmEngine =
	({ wasm, chainId, fork }) =>
	(fetch) =>
		createWasmBackend({ wasm, chainId, fork, fetch })
