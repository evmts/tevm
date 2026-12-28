import { configureFork } from './configureEngine.js'
import { guardNulBytes } from './guardNulBytes.js'
import { parseRpcResponse } from './parseRpcResponse.js'
import { resolveFork } from './resolveFork.js'

/**
 * Return whether `value` is a valid WebAssembly binary source or compiled module.
 * @param {unknown} value
 * @returns {value is import('./ZevmWasmOptions.js').ZevmWasmSource}
 */
export const isWasmSource = (value) =>
	value instanceof ArrayBuffer ||
	Object.prototype.toString.call(value) === '[object ArrayBuffer]' ||
	(ArrayBuffer.isView(value) &&
		(typeof SharedArrayBuffer === 'undefined' || !(value.buffer instanceof SharedArrayBuffer))) ||
	(typeof WebAssembly !== 'undefined' && value instanceof WebAssembly.Module)

/**
 * Resolve execution capabilities advertised by `@evmts/zevm/browser`.
 * Releases that explicitly export `wasmBackendCapabilities` are authoritative; `@evmts/zevm >= 0.2.0`
 * (identified by `createWasmLightClient`) supports `fork`, `fetch`, `hardfork`, and `postQuantum`
 * natively without exporting a separate capabilities table.
 * @param {{ wasmBackendCapabilities?: { fork?: boolean; fetch?: boolean; hardfork?: boolean; postQuantum?: boolean } | undefined; createWasmLightClient?: unknown }} mod
 * @returns {{ fork?: boolean; fetch?: boolean; hardfork?: boolean; postQuantum?: boolean } | undefined}
 */
const resolveWasmCapabilities = (mod) => {
	if (mod.wasmBackendCapabilities !== undefined) return mod.wasmBackendCapabilities
	if ('createWasmLightClient' in mod && typeof mod.createWasmLightClient === 'function')
		return { fork: true, fetch: true, hardfork: true, postQuantum: true }
	return undefined
}

/**
 * Create a {@link ZevmBackend} backed by `@evmts/zevm`'s compiled WebAssembly reactor.
 * Requires no Node built-ins and runs in browsers, edge workers, Deno, Bun, and Node.js.
 *
 * When `wasm` is omitted in a browser or worker, `@evmts/zevm/browser` automatically fetches its bundled
 * `zevm.wasm` relative to the module URL. Pass `wasm` (raw bytes or a compiled `WebAssembly.Module`) when
 * running in Node.js, Cloudflare Workers, or custom asset setups. Explicit execution options and custom
 * fetch require corresponding capabilities from `@evmts/zevm/browser`.
 * @param {import('./ZevmWasmOptions.js').ZevmWasmOptions} [options]
 * @returns {Promise<import('./ZevmEngine.js').ZevmBackend>}
 * @throws {TypeError} When `chainId` is not a positive safe integer, `wasm` is not a valid binary/module, or `fetch` is not a function.
 * @throws {Error} When `@evmts/zevm/browser` is unavailable or fails to instantiate the WASM reactor.
 * @example
 * import { createWasmBackend, createZevmEngine } from '@tevm/node'
 * const engine = createZevmEngine({ backend: await createWasmBackend({ chainId: 31337 }) })
 * console.log(await engine.request({ method: 'eth_chainId' }))
 * await engine.close()
 */
export async function createWasmBackend(options = {}) {
	if (options === null || typeof options !== 'object' || Array.isArray(options)) {
		throw new TypeError('createWasmBackend requires an options object')
	}
	if (options.chainId !== undefined && (!Number.isSafeInteger(options.chainId) || options.chainId < 1)) {
		throw new TypeError('chainId must be a positive safe integer')
	}
	if (options.wasm !== undefined && !isWasmSource(options.wasm)) {
		throw new TypeError('wasm must be an ArrayBuffer, ArrayBufferView, or WebAssembly.Module')
	}
	if (options.fetch !== undefined && typeof options.fetch !== 'function') {
		throw new TypeError('fetch must be a function')
	}
	const fork = resolveFork(options.fork)
	let mod
	try {
		mod = await import('@evmts/zevm/browser')
	} catch (cause) {
		throw new Error(
			'@tevm/node could not load `@evmts/zevm/browser` for WASM execution. Install `@evmts/zevm` (>= 0.1.0), or pass a custom `backend` implementing `{ rpc(json), close() }`.',
			{ cause },
		)
	}
	if (typeof mod?.createWasmBackend !== 'function') {
		throw new Error(
			'`@evmts/zevm/browser` does not export `createWasmBackend`. Upgrade `@evmts/zevm` to >= 0.1.0 or pass a custom `backend`.',
		)
	}
	const capabilities = resolveWasmCapabilities(mod)
	for (const key of /** @type {const} */ (['hardfork', 'postQuantum', 'fetch'])) {
		if (options[key] !== undefined && capabilities?.[key] !== true)
			throw new Error(
				`The installed \`@evmts/zevm/browser\` WASM backend does not support \`${key}\`. Upgrade to a release that advertises \`${key}\` in \`wasmBackendCapabilities\`.`,
			)
	}
	/** @type {import('./ZevmWasmOptions.js').ZevmWasmOptions} */
	const forwarded = {}
	for (const key of /** @type {const} */ (['chainId', 'wasm', 'fetch', 'hardfork', 'postQuantum'])) {
		if (options[key] !== undefined) Object.assign(forwarded, { [key]: options[key] })
	}
	// The 0.2.0 constructor accepts "fork" but drops unknown nested options.
	// Never let it silently turn a hash pin into a number or latest fork.
	const constructorFork = capabilities?.fork === true && fork?.blockHash === undefined
	if (constructorFork && fork !== undefined) forwarded.fork = fork
	const inner = await mod.createWasmBackend(forwarded)
	if (fork && !constructorFork) await resetWasmFork(inner, fork)
	return {
		// Reject raw NUL bytes up front for parity with the native C-string boundary (RFC 8259).
		rpc: guardNulBytes((json) => inner.rpc(json)),
		close: () => inner.close(),
	}
}

/**
 * Configure a fork on a reactor without constructor-time fork support. Release the reactor if
 * initialization fails and let the original RPC error reach the caller.
 * @param {import('./ZevmEngine.js').ZevmBackend} backend
 * @param {NonNullable<import('./ZevmWasmOptions.js').ZevmWasmOptions['fork']>} fork
 */
const resetWasmFork = async (backend, fork) => {
	let id = 0
	try {
		await configureFork(async (request) => {
			const response = await backend.rpc(JSON.stringify({ ...request, jsonrpc: '2.0', id: ++id }))
			return parseRpcResponse(response, id)
		}, fork)
	} catch (error) {
		try {
			await backend.close()
		} catch {
			// Preserve the fork initialization error.
		}
		throw error
	}
}
