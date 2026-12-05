import { isWasmSource } from './createWasmBackend.js'

/**
 * @typedef {{
 *   chainId: number | undefined
 *   postQuantum: import('./ZevmEngine.js').ResolvedPostQuantumConfig
 *   nativeConfig: import('./NativeNode.js').NativeNodeConfig
 *   wasmOptions: import('./ZevmWasmOptions.js').ZevmWasmOptions
 * }} ResolvedEngineOptions
 */

/** @param {import('./ZevmEngine.js').ZevmEngineOptions} options */
const validateIntegers = (options) => {
	for (const [name, value] of Object.entries({
		chainId: options.chainId,
		'common.id': options.common?.id,
		interval: options.mining?.interval,
		blockNumber: options.fork?.blockNumber,
	})) {
		if (value !== undefined && (!Number.isSafeInteger(value) || value < 0))
			throw new TypeError(`${name} must be an unsigned safe integer`)
	}
	if (options.chainId !== undefined && options.common?.id !== undefined && options.chainId !== options.common.id)
		throw new TypeError(
			`chainId (${options.chainId}) conflicts with common.id (${options.common.id}); pass one, or make them equal`,
		)
}

/** @param {import('./ZevmEngine.js').ZevmEngineOptions} options */
const validateBackendOptions = (options) => {
	if (
		options.consoleLog !== undefined &&
		typeof options.consoleLog !== 'boolean' &&
		typeof options.consoleLog !== 'function'
	)
		throw new TypeError('consoleLog must be a boolean or a function')
	if (options.backend !== undefined && options.wasm !== undefined)
		throw new TypeError('pass either `backend` or `wasm`, not both')
	if (options.wasm !== undefined && typeof options.wasm !== 'boolean' && !isWasmSource(options.wasm))
		throw new TypeError('wasm must be a boolean, ArrayBuffer, ArrayBufferView, or WebAssembly.Module')
	if (options.fetch !== undefined && typeof options.fetch !== 'function')
		throw new TypeError('fetch must be a function')
	const cacheDir = options.fork?.cacheDir
	if (cacheDir !== undefined && (typeof cacheDir !== 'string' || cacheDir === ''))
		throw new TypeError('fork.cacheDir must be a non-empty string')
}

/** @param {import('./ZevmEngine.js').ZevmEngineOptions} options */
const validateExecutionOptions = (options) => {
	if (options.hardfork !== undefined && (typeof options.hardfork !== 'string' || options.hardfork.trim() === ''))
		throw new TypeError('hardfork must be a non-empty string')
	const postQuantum = options.postQuantum
	if (postQuantum === undefined) return
	if (typeof postQuantum !== 'object' || postQuantum === null || Array.isArray(postQuantum))
		throw new TypeError('postQuantum must be an options object')
	for (const key of /** @type {const} */ (['enableEip8141', 'enablePqPrecompiles'])) {
		if (postQuantum[key] !== undefined && typeof postQuantum[key] !== 'boolean')
			throw new TypeError(`postQuantum.${key} must be a boolean`)
	}
}

/**
 * Validate engine options and derive the chain ID, the resolved post-quantum configuration, and the
 * configuration passed to the native and WASM backends. Hardfork and post-quantum fields reach a
 * backend only when the caller set `hardfork` or `postQuantum`, because `@evmts/zevm@0.1.0`'s native
 * `NativeNode` rejects unknown config fields.
 * @param {import('./ZevmEngine.js').ZevmEngineOptions} options
 * @returns {ResolvedEngineOptions}
 * @throws {TypeError} When an option has the wrong type or conflicts with another.
 * @example
 * import { resolveEngineOptions } from './resolveEngineOptions.js'
 * resolveEngineOptions({ hardfork: 'bogota' }).nativeConfig // { hardfork: 'bogota', enable_eip8141: true, ... }
 */
export const resolveEngineOptions = (options) => {
	validateIntegers(options)
	validateBackendOptions(options)
	validateExecutionOptions(options)
	const chainId = options.chainId ?? options.common?.id
	const hardfork = (options.hardfork ?? 'osaka').trim().toLowerCase()
	const isBogota = hardfork === 'bogota' || hardfork === 'hegota'
	/** @type {import('./ZevmEngine.js').ResolvedPostQuantumConfig} */
	const postQuantum = Object.freeze({
		hardfork,
		enableEip8141: options.postQuantum?.enableEip8141 ?? isBogota,
		enablePqPrecompiles: options.postQuantum?.enablePqPrecompiles ?? false,
	})
	const explicit = options.hardfork !== undefined || options.postQuantum !== undefined
	const nativeConfig = {
		...(chainId === undefined ? {} : { chain_id: chainId }),
		...(explicit
			? {
					hardfork,
					enable_eip8141: postQuantum.enableEip8141,
					enable_pq_precompiles: postQuantum.enablePqPrecompiles,
				}
			: {}),
	}
	const wasmSource = options.wasm === true || options.wasm === false ? undefined : options.wasm
	const wasmOptions = {
		...(chainId === undefined ? {} : { chainId }),
		...(wasmSource === undefined ? {} : { wasm: wasmSource }),
		...(options.fork === undefined ? {} : { fork: options.fork }),
		...(options.fetch === undefined ? {} : { fetch: options.fetch }),
		...(explicit
			? {
					hardfork,
					postQuantum: {
						enableEip8141: postQuantum.enableEip8141,
						enablePqPrecompiles: postQuantum.enablePqPrecompiles,
					},
				}
			: {}),
	}
	return { chainId, postQuantum, nativeConfig, wasmOptions }
}
