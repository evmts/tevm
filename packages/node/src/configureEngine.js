import { NativeRpcError } from './NativeRpcError.js'

/**
 * Only the backend knows whether it applied the pin. Checking an upstream header separately
 * would leave later state reads free to select a different block at the same height.
 * @param {import('./ZevmEngine.js').JsonValue} info
 * @param {string} hash
 * @param {number | undefined} height
 */
const confirmsPin = (info, hash, height) => {
	if (!info || typeof info !== 'object' || Array.isArray(info)) return false
	const fork = info['fork']
	if (!fork || typeof fork !== 'object' || Array.isArray(fork)) return false
	const actual = fork['blockHash']
	const number = fork['blockNumber']
	return (
		fork['enabled'] === true &&
		fork['follow'] === false &&
		typeof actual === 'string' &&
		actual.toLowerCase() === hash.toLowerCase() &&
		typeof number === 'string' &&
		/^0x[\da-fA-F]+$/.test(number) &&
		(height === undefined || BigInt(number) === BigInt(height))
	)
}

/**
 * Configure a fresh fork or check a preconfigured hash on a caller-owned backend.
 * @param {(request: import('./ZevmEngine.js').EngineRequest) => Promise<import('./ZevmEngine.js').JsonValue>} execute
 * @param {NonNullable<import('./ZevmEngine.js').ZevmEngineOptions['fork']>} fork
 * @param {boolean} [injected] An existing backend must already be pinned when a hash is requested.
 * @returns {Promise<void>}
 * @throws {Error} When the backend rejects the fork configuration.
 */
export const configureFork = async (execute, fork, injected = false) => {
	const { url: jsonRpcUrl, blockNumber, blockHash, cacheDir } = fork
	const forking = {
		jsonRpcUrl,
		...(blockNumber === undefined ? {} : { blockNumber }),
		...(blockHash === undefined ? {} : { blockHash }),
		...(cacheDir === undefined ? {} : { cacheDir }),
	}
	try {
		if (!injected || blockHash === undefined) {
			const applied = await execute({ method: 'anvil_reset', params: [{ forking }] })
			if (blockHash !== undefined && applied !== true)
				throw new NativeRpcError({ code: -32016, message: 'ForkBlockUnavailable' })
		}
		if (blockHash !== undefined) {
			const info = await execute({ method: 'zevm_nodeInfo' })
			if (!confirmsPin(info, blockHash, blockNumber))
				throw new NativeRpcError({ code: -32016, message: 'ForkBlockUnavailable' })
		}
	} catch (cause) {
		if (blockHash !== undefined) {
			if (cause instanceof NativeRpcError && (cause.code === -32601 || cause.code === -32602))
				throw new Error('fork.blockHash requires a ZEVM backend that supports and confirms hash-pinned forks.', {
					cause,
				})
			throw cause
		}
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
	if (options.fork && !forkHandled) await configureFork(execute, options.fork, options.backend !== undefined)
	if (options.mining?.auto !== undefined) await execute({ method: 'evm_setAutomine', params: [options.mining.auto] })
	if (options.mining?.interval !== undefined)
		await execute({ method: 'evm_setIntervalMining', params: [options.mining.interval] })
}
