/**
 * Full-client options and their native JSON names. Both explicit and automatic
 * WASM selection must reject any of these fields, even when set to false or zero.
 * @satisfies {readonly (readonly [keyof import('./ZevmEngine.js').ZevmEngineOptions, keyof import('./NativeNode.js').NativeNodeConfig])[]}
 */
const fields = /** @type {const} */ ([
	['datadir', 'datadir'],
	['storageEngine', 'storage_engine'],
	['cacheMb', 'cache_mb'],
	['historyRetention', 'history_retention'],
	['era1Dir', 'era1_dir'],
	['genesisAllocPath', 'genesis_alloc_path'],
	['allowEngineMethods', 'allow_engine_methods'],
])

/** Internal native configuration shared by option resolution and backend selection. */
export const fullClientConfig = {
	/**
	 * @param {import('./ZevmEngine.js').ZevmEngineOptions} options
	 * @returns {import('./NativeNode.js').NativeNodeConfig}
	 */
	fromOptions(options) {
		return Object.fromEntries(
			fields.flatMap(([key, nativeKey]) => (options[key] === undefined ? [] : [[nativeKey, options[key]]])),
		)
	},

	/**
	 * @param {import('./NativeNode.js').NativeNodeConfig} config
	 * @returns {boolean}
	 */
	isSet(config) {
		return fields.some(([, key]) => config[key] !== undefined)
	},
}
