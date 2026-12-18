/**
 * Load `@evmts/zevm`'s native `NativeNode` class without a static `node:` import, so browser bundles
 * of `@tevm/node` contain no Node built-ins.
 *
 * Runtimes that can synchronously require the addon use `process.getBuiltinModule`. Others load
 * the addon's ESM entry during engine initialization.
 */

/** Error message for a runtime that can load neither the native addon nor `node:module`. */
export const NATIVE_UNAVAILABLE =
	'@tevm/node cannot load the native ZEVM addon in this environment. The default native backend requires Node.js, Bun, or Deno. In a browser or WASM host, omit `wasm: false` for automatic `@evmts/zevm/browser` WASM loading, or pass a `backend` that implements `{ rpc(json), close() }`: createZevmEngine({ backend }).'

/**
 * @typedef {{
 *   getBuiltinModule?: (id: string) => import('./NativeNode.js').NodeModule | undefined
 *   versions?: { node?: string; bun?: string; deno?: string }
 *   cwd?: () => string
 * }} ProcessLike
 */

/** @returns {ProcessLike | undefined} */
const runtimeProcess = () => /** @type {{process?: ProcessLike}} */ (globalThis).process

/**
 * Return `node:module` when the runtime exposes it through `process.getBuiltinModule`.
 * @returns {import('./NativeNode.js').NodeModule | undefined}
 */
export const getNodeModule = () => {
	const getBuiltinModule = runtimeProcess()?.getBuiltinModule
	return typeof getBuiltinModule === 'function' ? getBuiltinModule('node:module') : undefined
}

/**
 * Return whether this is a server runtime (Node.js, Bun, or Deno) that can import the native addon.
 * @returns {boolean}
 */
export const isServerRuntime = () => {
	const versions = runtimeProcess()?.versions
	return typeof versions?.node === 'string' || typeof versions?.bun === 'string' || typeof versions?.deno === 'string'
}

/**
 * Import the optional addon through its ESM entry. The computed specifier keeps the native entry
 * out of browser bundles.
 * @returns {Promise<import('./NativeNode.js').NativeNodeConstructor>}
 */
export const importNativeNode = async () => {
	const pkg = ['@evmts', 'zevm'].join('/')
	try {
		const mod = await import(/* @vite-ignore */ pkg)
		if (typeof mod?.NativeNode !== 'function') throw new Error(NATIVE_UNAVAILABLE)
		return mod.NativeNode
	} catch (cause) {
		throw nativeLoadError(cause)
	}
}

/** @param {unknown} cause @returns {unknown} */
const nativeLoadError = (cause) => {
	const error = /** @type {{code?: unknown; message?: unknown}} */ (cause)
	if (
		(error?.code === 'ERR_MODULE_NOT_FOUND' || error?.code === 'MODULE_NOT_FOUND') &&
		/['"]@evmts\/zevm['"]/.test(String(error.message))
	)
		return new Error(
			'@tevm/node could not find the optional dependency `@evmts/zevm`. Install `@evmts/zevm` for the native backend, or pass a `backend` that implements `{ rpc(json), close() }`.',
			{ cause },
		)
	return cause
}

/**
 * Resolve the module that `createRequire` resolves `@evmts/zevm` from. A CommonJS bundle has no
 * `import.meta.url` (esbuild compiles it to `undefined`), so it uses `__filename`.
 * @returns {string}
 */
const requireBase = () => {
	const url = /** @type {string | undefined} */ (import.meta.url)
	if (typeof url === 'string' && url !== '') return url
	if (typeof __filename === 'string' && __filename !== '') return __filename
	const cwd = runtimeProcess()?.cwd?.()
	if (typeof cwd !== 'string' || cwd === '') throw new Error(NATIVE_UNAVAILABLE)
	return `${cwd}/package.json`
}

/**
 * Load `NativeNode` from the optional `@evmts/zevm` dependency.
 * @param {import('./NativeNode.js').NodeModule | undefined} nodeModule `node:module`, or `undefined` when unavailable.
 * @returns {import('./NativeNode.js').NativeNodeConstructor}
 * @throws {Error} When `nodeModule` has no `createRequire`, or `@evmts/zevm` is not installed.
 * @example
 * import { getNodeModule, loadNativeNode } from './loadNativeNode.js'
 * const NativeNode = loadNativeNode(getNodeModule())
 */
export const loadNativeNode = (nodeModule) => {
	if (typeof nodeModule?.createRequire !== 'function') throw new Error(NATIVE_UNAVAILABLE)
	try {
		const mod = nodeModule.createRequire(requireBase())('@evmts/zevm')
		if (typeof mod?.NativeNode !== 'function') throw new Error(NATIVE_UNAVAILABLE)
		return mod.NativeNode
	} catch (cause) {
		throw nativeLoadError(cause)
	}
}
