import { NativeRpcError } from './NativeRpcError.js'

/**
 * Reset the backend to a fork, using native disk caching when requested.
 * @param {(request: import('./ZevmEngine.js').EngineRequest) => Promise<import('./ZevmEngine.js').JsonValue>} execute
 * @param {NonNullable<import('./ZevmEngine.js').ZevmEngineOptions['fork']>} fork
 * @returns {Promise<void>}
 * @throws {Error} When the backend rejects the fork configuration.
 */
export const configureFork = async (execute, fork) => {
	const { url: jsonRpcUrl, blockNumber, cacheDir } = fork
	const forking = {
		jsonRpcUrl,
		...(blockNumber === undefined ? {} : { blockNumber }),
		...(cacheDir === undefined ? {} : { cacheDir }),
	}
	try {
		await execute({ method: 'anvil_reset', params: [{ forking }] })
	} catch (cause) {
		if (
			cacheDir !== undefined &&
			cause instanceof NativeRpcError &&
			cause.code === -32602 &&
			!/\b(?:url|scheme|block|rpc)\b/i.test(cause.shortMessage ?? cause.message)
		)
			throw new Error('fork.cacheDir requires @evmts/zevm >= 0.2.0 with fork cache support.', { cause })
		throw cause
	}
}

/**
 * Reject an injected backend whose `eth_chainId` differs from the configured chain ID.
 * A backend without `eth_chainId` (-32601) cannot be checked and passes.
 * @param {(request: import('./ZevmEngine.js').EngineRequest) => Promise<import('./ZevmEngine.js').JsonValue>} execute
 * @param {number} chainId
 */
const checkChainId = async (execute, chainId) => {
	/** @type {import('./ZevmEngine.js').JsonValue | undefined} */
	let actual
	try {
		actual = await execute({ method: 'eth_chainId' })
	} catch (error) {
		if (!(error instanceof NativeRpcError && error.code === -32601)) throw error
	}
	if (
		actual !== undefined &&
		(typeof actual !== 'string' || !/^0x[0-9a-fA-F]+$/.test(actual) || BigInt(actual) !== BigInt(chainId))
	)
		throw new Error(
			`backend reports chain ID ${JSON.stringify(actual)} but chainId is ${chainId}; configure the backend with the same chain ID or omit chainId`,
		)
}

/**
 * Apply engine options that are set through JSON-RPC once the backend exists: the injected
 * backend's chain ID check, the fork (`anvil_reset`, with `cacheDir` only when set), and mining mode.
 * @param {(request: import('./ZevmEngine.js').EngineRequest) => Promise<import('./ZevmEngine.js').JsonValue>} execute
 * Sends one request to the backend and returns its result.
 * @param {import('./ZevmEngine.js').ZevmEngineOptions} options
 * @param {number | undefined} chainId Resolved chain ID.
 * @param {boolean} [forkHandled] Whether the backend already configured the fork.
 * @returns {Promise<void>}
 * @throws {Error} When a request fails or an injected backend reports a different chain ID.
 * @example
 * import { configureEngine } from './configureEngine.js'
 * await configureEngine(execute, { fork: { url: 'http://127.0.0.1:8545', cacheDir: '.fork-cache' } }, undefined)
 */
export const configureEngine = async (execute, options, chainId, forkHandled) => {
	if (options.backend !== undefined && chainId !== undefined) await checkChainId(execute, chainId)
	if (options.fork && !forkHandled) await configureFork(execute, options.fork)
	if (options.mining?.auto !== undefined) await execute({ method: 'evm_setAutomine', params: [options.mining.auto] })
	if (options.mining?.interval !== undefined)
		await execute({ method: 'evm_setIntervalMining', params: [options.mining.interval] })
}
