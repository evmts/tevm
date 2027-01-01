// Bundled in place of `@evmts/zevm/browser`. It uses the page's already-compiled module and
// reports each JSON-RPC call; request and response text pass through untouched.
import * as zevm from 'real:zevm-browser'

export const { createWasmLightClient } = zevm

export const createWasmBackend = async (options = {}) => {
	const host = globalThis.__tevmDocs
	const inner = await zevm.createWasmBackend({ wasm: host?.wasm, ...options })
	const engine = host ? ++host.engines : 0
	return {
		rpc(json) {
			if (!host) return inner.rpc(json)
			const started = performance.now()
			const done = (response) => {
				const { method } = JSON.parse(json)
				host.onRpc({
					engine,
					method,
					ms: performance.now() - started,
					error: JSON.parse(response ?? '{}').error?.message,
				})
				return response
			}
			const response = inner.rpc(json)
			return response instanceof Promise ? response.then(done) : done(response)
		},
		close: () => inner.close(),
	}
}
