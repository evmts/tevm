import { guardNulBytes } from './guardNulBytes.js'

/** Config fields that `@evmts/zevm@0.1.0`'s `NativeNode` rejects. */
const EXTENDED_FIELDS = [
	'hardfork',
	'enable_eip8141',
	'enable_pq_precompiles',
	'datadir',
	'storage_engine',
	'cache_mb',
	'history_retention',
	'era1_dir',
	'genesis_alloc_path',
	'allow_engine_methods',
]

// Recognize released hardfork names only for the compatibility diagnostic. Successful native
// construction remains authoritative for newer hardforks and runtime-specific aliases.
const KNOWN_HARDFORKS = new Set([
	'frontier',
	'homestead',
	'tangerine_whistle',
	'spurious_dragon',
	'byzantium',
	'constantinople',
	'petersburg',
	'istanbul',
	'muir_glacier',
	'berlin',
	'london',
	'arrow_glacier',
	'gray_glacier',
	'paris',
	'shanghai',
	'cancun',
	'prague',
	'osaka',
	'amsterdam',
	'bogota',
	'hegota',
])

/**
 * Construct a `NativeNode`. If the addon rejects known execution options but accepts the same chain
 * ID alone, provide compatibility guidance while preserving the original initialization error.
 * @param {import('./NativeNode.js').NativeNodeConstructor} NativeNode
 * @param {import('./NativeNode.js').NativeNodeConfig} config
 * @returns {import('./NativeNode.js').NativeNode}
 */
const construct = (NativeNode, config) => {
	try {
		return new NativeNode(config)
	} catch (cause) {
		if (!EXTENDED_FIELDS.some((field) => field in config)) throw cause
		if (config.hardfork !== undefined && !KNOWN_HARDFORKS.has(config.hardfork)) throw cause
		for (const flag of [config.enable_eip8141, config.enable_pq_precompiles]) {
			if (flag !== undefined && typeof flag !== 'boolean') throw cause
		}
		/** @type {import('./NativeNode.js').NativeNode} */
		let legacy
		try {
			legacy = new NativeNode(config.chain_id === undefined ? {} : { chain_id: config.chain_id })
		} catch {
			throw cause
		}
		legacy.close()
		throw new Error(
			'The installed `@evmts/zevm` native addon rejected the requested `hardfork` or `postQuantum` configuration. If using a release that lacks these options, such as 0.1.0, upgrade `@evmts/zevm` to a release that supports them or omit the options.',
			{ cause },
		)
	}
}

/**
 * Create a {@link import('./ZevmEngine.js').ZevmBackend} over one `@evmts/zevm` `NativeNode`.
 * Uses the non-blocking `rpcAsync` when the addon provides it, and the synchronous `rpc` otherwise.
 * @param {import('./NativeNode.js').NativeNodeConstructor} NativeNode The `NativeNode` class.
 * @param {import('./NativeNode.js').NativeNodeConfig} config Native node configuration.
 * @returns {import('./ZevmEngine.js').ZevmBackend}
 * @throws {Error} When the addon rejects the configuration. An addon that predates `hardfork` and
 * post-quantum fields produces an error that asks the caller to upgrade `@evmts/zevm`.
 * @example
 * import { createNativeBackend } from './createNativeBackend.js'
 * const backend = createNativeBackend(NativeNode, { chain_id: 1 })
 * await backend.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}')
 * backend.close()
 */
export const createNativeBackend = (NativeNode, config) => {
	const native = construct(NativeNode, config)
	const rpcAsync = native.rpcAsync
	return {
		rpc: guardNulBytes(
			typeof rpcAsync === 'function' ? (json) => rpcAsync.call(native, json) : (json) => native.rpc(json),
		),
		close: () => native.close(),
	}
}
