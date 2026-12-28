import { guardNulBytes } from './guardNulBytes.js'

/** Execution-option fields that `@evmts/zevm@0.1.0`'s `NativeNode` rejects. */
const EXECUTION_FIELDS = ['hardfork', 'enable_eip8141', 'enable_pq_precompiles']

/** Full-client disk and engine-API fields introduced in `@evmts/zevm@0.2.0`. */
const FULL_CLIENT_FIELDS = [
	'datadir',
	'storage_engine',
	'cache_mb',
	'history_retention',
	'era1_dir',
	'genesis_alloc_path',
	'allow_engine_methods',
]

/** Error messages indicating a runtime path/IO/genesis startup error rather than an outdated addon. */
const FULL_CLIENT_RUNTIME_ERROR_RE =
	/\b(?:enoent|eacces|eperm|eexist|enotdir|eisdir|lock|permission|directory|genesis|era1|file|path|open|read|write|disk|storage)\b/i

// Recognize released hardfork names only for the compatibility diagnostic. Successful native
// construction remains authoritative for newer hardforks and runtime-specific aliases.
const KNOWN_HARDFORKS = new Set([
	'frontier',
	'homestead',
	'dao',
	'tangerine_whistle',
	'tangerinewhistle',
	'spurious_dragon',
	'spuriousdragon',
	'byzantium',
	'constantinople',
	'petersburg',
	'istanbul',
	'muir_glacier',
	'muirglacier',
	'berlin',
	'london',
	'arrow_glacier',
	'arrowglacier',
	'gray_glacier',
	'grayglacier',
	'merge',
	'paris',
	'shanghai',
	'cancun',
	'prague',
	'osaka',
	'amsterdam',
	'glamsterdam',
	'bogota',
	'hegota',
])

/**
 * Return whether an error came from an `@evmts/zevm` JS wrapper whose `.node` binary predates `nodeRpcAsync`.
 * @param {unknown} error
 * @returns {boolean}
 */
const isUnsupportedRpcAsyncError = (error) =>
	error instanceof Error && error.message.includes('does not support rpcAsync')

const INVALID_REQUEST = '{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}'

/**
 * ZEVM 0.2.0 treats every object without an id as a notification, even when it lacks a
 * valid JSON-RPC version or method. Remove this adapter once the minimum addon checks
 * the envelope before suppressing replies. Never replay a batch or re-encode native results.
 * @internal
 * @param {string} json
 * @param {string | null} response
 * @returns {string | null}
 */
export const restoreInvalidRequests = (json, response) => {
	if (response !== null && !response.trimStart().startsWith('[')) return response
	const input = JSON.parse(json)
	let invalid = 0
	let notifications = 0
	for (const item of Array.isArray(input) ? input : [input]) {
		if (item === null || typeof item !== 'object' || Array.isArray(item) || Object.hasOwn(item, 'id')) continue
		if (item.jsonrpc === '2.0' && typeof item.method === 'string') notifications++
		else invalid++
	}
	if (invalid === 0) return response
	if (!Array.isArray(input)) return INVALID_REQUEST
	// Newer addons may already include errors. Only fill in missing entries.
	const returned = response === null ? 0 : JSON.parse(response).length
	const missing = input.length - notifications - returned
	if (missing <= 0 || missing > invalid) return response
	const errors = Array(missing).fill(INVALID_REQUEST).join(',')
	if (response === null || returned === 0) return `[${errors}]`
	return `${response.trimEnd().slice(0, -1)},${errors}]`
}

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
		const hasExecution = EXECUTION_FIELDS.some((field) => field in config)
		const hasFullClient = FULL_CLIENT_FIELDS.some((field) => field in config)
		if (!hasExecution && !hasFullClient) throw cause
		if (config.hardfork !== undefined && !KNOWN_HARDFORKS.has(config.hardfork)) throw cause
		for (const flag of [config.enable_eip8141, config.enable_pq_precompiles]) {
			if (flag !== undefined && typeof flag !== 'boolean') throw cause
		}
		if (hasFullClient && cause instanceof Error && FULL_CLIENT_RUNTIME_ERROR_RE.test(cause.message)) {
			throw cause
		}
		/** @type {import('./NativeNode.js').NativeNode} */
		let legacy
		try {
			legacy = new NativeNode(config.chain_id === undefined ? {} : { chain_id: config.chain_id })
		} catch {
			throw cause
		}
		try {
			legacy.close()
		} catch {
			// Preserve the original initialization error over a probe teardown failure.
		}
		const message = hasExecution
			? 'The installed `@evmts/zevm` native addon rejected the requested `hardfork` or `postQuantum` configuration. If using a release that lacks these options, such as 0.1.0, upgrade `@evmts/zevm` to a release that supports them or omit the options.'
			: 'The installed `@evmts/zevm` native addon rejected the requested full-client storage or Engine API configuration. Upgrade `@evmts/zevm` to >= 0.2.0 or verify the configured paths and options.'
		throw new Error(message, { cause })
	}
}

/**
 * Create a {@link import('./ZevmEngine.js').ZevmBackend} over one `@evmts/zevm` `NativeNode`.
 * By default uses the non-blocking `rpcAsync` when the addon provides it, and falls back to synchronous `rpc`
 * if the compiled `.node` binary predates `nodeRpcAsync`.
 * @param {import('./NativeNode.js').NativeNodeConstructor} NativeNode The `NativeNode` class.
 * @param {import('./NativeNode.js').NativeNodeConfig} config Native node configuration.
 * @param {'async' | 'sync'} [scheduling] Run short local calls inline only when explicitly requested.
 * @returns {import('./ZevmEngine.js').ZevmBackend}
 * @throws {Error} When the addon rejects the configuration. An addon that predates `hardfork` and
 * post-quantum fields produces an error that asks the caller to upgrade `@evmts/zevm`.
 * @example
 * import { createNativeBackend } from './createNativeBackend.js'
 * const backend = createNativeBackend(NativeNode, { chain_id: 1 })
 * await backend.rpc('{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}')
 * backend.close()
 */
export const createNativeBackend = (NativeNode, config, scheduling = 'async') => {
	const native = construct(NativeNode, config)
	let useAsync = scheduling !== 'sync' && typeof native.rpcAsync === 'function'
	/** @param {string} json */
	const dispatchSync = (json) => restoreInvalidRequests(json, native.rpc(json))
	/** @param {string} json */
	const dispatch = (json) => {
		if (!useAsync || typeof native.rpcAsync !== 'function') return dispatchSync(json)
		/** @type {Promise<string | null>} */
		let pending
		try {
			pending = native.rpcAsync(json)
		} catch (error) {
			if (!isUnsupportedRpcAsyncError(error)) throw error
			useAsync = false
			return dispatchSync(json)
		}
		return Promise.resolve(pending).then(
			(response) => restoreInvalidRequests(json, response),
			(error) => {
				if (!isUnsupportedRpcAsyncError(error)) throw error
				useAsync = false
				return dispatchSync(json)
			},
		)
	}
	return {
		rpc: guardNulBytes(dispatch),
		close: () => native.close(),
	}
}
