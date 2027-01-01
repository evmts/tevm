import { cloneValue } from './cloneValue.js'
import { configureEngine } from './configureEngine.js'
import { createBlockPoller } from './createBlockPoller.js'
import { createConsoleLogDrain } from './createConsoleLogDrain.js'
import { createEngineRpc } from './createEngineRpc.js'
import { createEventEmitter } from './createEventEmitter.js'
import { parseRpcResponse } from './parseRpcResponse.js'
import { resolveEngineOptions } from './resolveEngineOptions.js'
import { selectEngineBackend } from './selectEngineBackend.js'

/**
 * Stop the poller, release the backend once, and always notify and remove listeners.
 * @param {{
 *   events: import('./ZevmEngine.js').ZevmEngine['events']
 *   blocks: ReturnType<typeof createBlockPoller>
 *   releaseBackend: () => void | Promise<void>
 *   isClosed: () => boolean
 * }} lifecycle
 */
const createEngineShutdown =
	({ events, blocks, releaseBackend, isClosed }) =>
	async () => {
		if (isClosed()) return
		blocks.stop()
		try {
			await releaseBackend()
		} finally {
			events.emit('close')
			events.removeAllListeners()
		}
	}

/**
 * Create the event emitter and route observer failures to its error listeners.
 * @param {(event: string) => void} onChange
 */
const createEngineEvents = (onChange) => {
	/** @type {import('./ZevmEngine.js').ZevmEngine['events']} */
	const events = createEventEmitter({
		copyArgs: (event, args) => (event === 'request' || event === 'response' ? cloneValue(args) : args),
		onListenerError: (error, event) => {
			if (event !== 'error') reportError(error)
		},
		onChange,
	})
	/** @param {unknown} error */
	const reportError = (error) => {
		if (events.listenerCount('error') > 0) events.emit('error', error)
	}
	/** @param {() => Promise<void>} work */
	const observe = async (work) => {
		try {
			await work()
		} catch (error) {
			reportError(error)
		}
	}
	return { events, reportError, observe }
}

/**
 * Create an isolated ZEVM engine with serialized JSON-RPC and events.
 * Uses a caller-supplied pluggable `backend` (such as a WASM EVM adapter) when
 * provided, and defaults to `@evmts/zevm`'s `NativeNode` otherwise. The native
 * addon is loaded only when no `backend` is given, so this module bundles for browsers.
 * Event listeners and the `consoleLog` handler are observers: their errors and async rejections
 * are delivered to `error` listeners and never change an RPC result. `request` and `response`
 * listeners receive copies of the payload, so mutating one changes neither the dispatched
 * request nor the caller's result.
 * @param {import('./ZevmEngine.js').ZevmEngineOptions} [options]
 * @returns {import('./ZevmEngine.js').ZevmEngine}
 * @throws {Error} If configuration is invalid or the default native addon is unavailable.
 * @example
 * import { createZevmEngine } from '@tevm/node'
 * const engine = createZevmEngine({ chainId: 31337 })
 * console.log(await engine.request({ method: 'eth_blockNumber' }))
 * await engine.close()
 * @example
 * import { createZevmEngine } from '@tevm/node'
 * // Print Solidity `console.log` output after eth_call and transaction requests.
 * const engine = createZevmEngine({ consoleLog: (message) => console.log(`[sol] ${message}`) })
 * engine.events.on('consoleLog', ({ signature, args }) => console.log(signature, args))
 * await engine.close()
 * @example
 * import { createZevmEngine } from '@tevm/node'
 * // Browser or WASM host: inject the backend. No Node built-in or native addon is loaded.
 * const engine = createZevmEngine({ backend: { rpc: (json) => wasm.rpc(json), close: () => wasm.free() } })
 * await engine.close()
 */
export function createZevmEngine(options) {
	if (options === undefined) options = {}
	if (options === null || typeof options !== 'object' || Array.isArray(options))
		throw new TypeError('createZevmEngine options must be an object')
	const resolved = resolveEngineOptions(options)
	const { chainId, postQuantum } = resolved
	const { backend: initialBackend, initBackend, forkHandled } = selectEngineBackend(options, resolved)
	// Keep the resolved fork across the async boundary. Spreading the caller's options
	// would drop inherited and non-enumerable backends and invoke unrelated getters.
	const { backend: injected, mining } = options
	const { fork } = resolved.wasmOptions
	const setup = {
		...(injected === undefined ? {} : { backend: injected }),
		...(fork === undefined ? {} : { fork }),
		...(mining === undefined ? {} : { mining }),
	}
	let backend = initialBackend
	let closed = false
	let initializedOk = false
	let id = 0
	const nextId = () => ++id
	const isClosed = () => closed
	const isReady = () => initializedOk
	/** @type {Promise<unknown>} */
	let queue = Promise.resolve()
	/** @template T @param {() => T | Promise<T>} operation @returns {Promise<T>} */
	const enqueue = (operation) => {
		const result = queue.then(operation)
		queue = result.then(
			() => undefined,
			() => undefined,
		)
		return result
	}
	const { events, reportError, observe } = createEngineEvents((event) => blocks.onChange(event))
	const getBackend = () => {
		if (!backend) throw new Error('ZEVM backend is not initialized')
		return backend
	}
	/** @param {import('./ZevmEngine.js').EngineRequest} request */
	const execute = async (request) => {
		const id = nextId()
		const response = await getBackend().rpc(JSON.stringify({ ...request, jsonrpc: '2.0', id }))
		return parseRpcResponse(response, id)
	}
	const logs = createConsoleLogDrain({ consoleLog: options.consoleLog, execute, events, reportError })
	const blocks = createBlockPoller({ enqueue, execute, events, isClosed, observe })
	const shutdown = createEngineShutdown({
		events,
		blocks,
		releaseBackend: () => {
			closed = true
			return backend?.close()
		},
		isClosed,
	})
	const initialized = enqueue(async () => {
		try {
			if (initBackend) backend = await initBackend()
			await configureEngine(execute, setup, chainId, forkHandled)
			initializedOk = true
		} catch (error) {
			await shutdown().catch(() => {})
			throw error
		}
	})
	// Expose initialization failures through ready() and RPC without an unhandled rejection.
	const ready = () => initialized
	const rpc = createEngineRpc({
		enqueue,
		ready,
		isReady,
		isClosed,
		nextId,
		getBackend,
		events,
		blocks,
		logs,
		observe,
		reportError,
	})
	return { events, postQuantum, ready, ...rpc, close: () => enqueue(shutdown) }
}
