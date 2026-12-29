import { createNativeBackend } from './createNativeBackend.js'
import { createWasmBackend, isWasmSource } from './createWasmBackend.js'
import {
	getNodeModule,
	importNativeNode,
	isServerRuntime,
	loadNativeNode,
	NATIVE_UNAVAILABLE,
} from './loadNativeNode.js'

/**
 * @typedef {{
 *   backend?: import('./ZevmEngine.js').ZevmBackend
 *   initBackend?: () => Promise<import('./ZevmEngine.js').ZevmBackend>
 *   forkHandled?: boolean
 * }} EngineBackendSelection
 */

/** Native configuration fields that only a disk-backed native node can honor. */
const DISK_CONFIG_KEYS = /** @type {const} */ ([
	'datadir',
	'storage_engine',
	'cache_mb',
	'history_retention',
	'era1_dir',
	'genesis_alloc_path',
	'allow_engine_methods',
])

/**
 * Create the native backend through the addon's ESM entry during initialization.
 * @param {import('./resolveEngineOptions.js').ResolvedEngineOptions} resolved
 * @param {import('./ZevmEngine.js').ZevmEngineOptions['nativeDispatch']} dispatch
 * @returns {Promise<import('./ZevmEngine.js').ZevmBackend>}
 */
const initNativeBackend = async (resolved, dispatch) =>
	createNativeBackend(await importNativeNode(), resolved.nativeConfig, dispatch)

/**
 * Choose the backend for an engine. Exactly one of `backend` (ready now) and `initBackend`
 * (created during `ready()`) is set.
 *
 * Order: an injected `backend`; WASM when `wasm` is `true` or a binary; the native addon,
 * synchronously where `createRequire` can load it and asynchronously through the ESM entry in other
 * server runtimes; otherwise WASM, unless `wasm: false` disabled it. WASM selections configure the
 * fork in their own initialization path.
 * @param {import('./ZevmEngine.js').ZevmEngineOptions} options
 * @param {import('./resolveEngineOptions.js').ResolvedEngineOptions} resolved
 * @returns {EngineBackendSelection}
 * @throws {TypeError} When an injected backend lacks `rpc` or `close`.
 * @throws {Error} When the native addon is required but cannot be loaded synchronously.
 * @example
 * import { resolveEngineOptions } from './resolveEngineOptions.js'
 * import { selectEngineBackend } from './selectEngineBackend.js'
 * const { backend, initBackend } = selectEngineBackend({}, resolveEngineOptions({}))
 */
export const selectEngineBackend = (options, resolved) => {
	const { nativeDispatch } = options
	if (nativeDispatch !== undefined && nativeDispatch !== 'async' && nativeDispatch !== 'sync')
		throw new TypeError("nativeDispatch must be 'async' or 'sync'")
	if (
		nativeDispatch === 'sync' &&
		(options.backend !== undefined ||
			(options.wasm !== undefined && options.wasm !== false) ||
			resolved.wasmOptions.fork !== undefined ||
			DISK_CONFIG_KEYS.some((key) => key in resolved.nativeConfig))
	)
		throw new TypeError("nativeDispatch: 'sync' requires a local in-memory native engine")
	if (options.backend !== undefined) {
		if (typeof options.backend?.rpc !== 'function' || typeof options.backend?.close !== 'function')
			throw new TypeError('backend must implement rpc(json) and close()')
		return { backend: options.backend }
	}
	if (options.wasm === true || isWasmSource(options.wasm))
		return { initBackend: () => createWasmBackend(resolved.wasmOptions), forkHandled: true }
	const nodeModule = getNodeModule()
	if (typeof nodeModule?.createRequire === 'function') {
		/** @type {import('./NativeNode.js').NativeNodeConstructor} */
		let NativeNode
		try {
			NativeNode = loadNativeNode(nodeModule)
		} catch (error) {
			const code = /** @type {{code?: unknown}} */ (error)?.code
			if (code === 'ERR_REQUIRE_ESM' || code === 'ERR_REQUIRE_ASYNC_MODULE')
				return { initBackend: () => initNativeBackend(resolved, nativeDispatch) }
			throw error
		}
		return { backend: createNativeBackend(NativeNode, resolved.nativeConfig, nativeDispatch) }
	}
	if (isServerRuntime()) return { initBackend: () => initNativeBackend(resolved, nativeDispatch) }
	if (options.wasm === false || nativeDispatch === 'sync') throw new Error(NATIVE_UNAVAILABLE)
	// The WASM reactor keeps state in memory. Falling back to it would drop the disk options silently.
	if (DISK_CONFIG_KEYS.some((key) => key in resolved.nativeConfig))
		throw new TypeError('full-client disk storage options require the native backend, which this runtime cannot load')
	// Browser or edge host with no explicit backend: auto-load @evmts/zevm's WASM reactor.
	return { initBackend: () => createWasmBackend(resolved.wasmOptions), forkHandled: true }
}
