import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

/** @type {Promise<Uint8Array<ArrayBuffer>> | undefined} */
let bytes
/** @type {Promise<WebAssembly.Module> | undefined} */
let compiled

/** `import.meta.url` is empty in the CommonJS build, where `__filename` exists instead. */
const here = () => (typeof __filename === 'string' ? __filename : fileURLToPath(import.meta.url))

/**
 * Reads the engine's WebAssembly build from the installed `@evmts/zevm` package.
 * @returns {Promise<Uint8Array<ArrayBuffer>>} Raw module bytes, read once per process.
 * @example
 * ```js
 * import { readEngineWasm } from './loadEngineWasm.js'
 *
 * const { byteLength } = await readEngineWasm()
 * ```
 */
export const readEngineWasm = () => {
	bytes ??= readFile(createRequire(here()).resolve('@evmts/zevm/zevm.wasm')).then((data) => new Uint8Array(data))
	return bytes
}

/**
 * Compiles the engine once and shares the module between replays.
 * @returns {Promise<WebAssembly.Module>} Compiled engine.
 * @example
 * ```js
 * import { loadEngineWasm } from './loadEngineWasm.js'
 *
 * const wasm = await loadEngineWasm()
 * ```
 */
export const loadEngineWasm = () => {
	compiled ??= readEngineWasm().then((data) => WebAssembly.compile(data))
	return compiled
}
