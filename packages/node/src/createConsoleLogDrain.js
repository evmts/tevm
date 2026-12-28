import { NativeRpcError } from './NativeRpcError.js'

/** Requests that execute EVM code and may capture Hardhat `console.log` calls. */
export const CONSOLE_LOG_METHODS = new Set([
	'eth_call',
	'eth_estimateGas',
	'eth_sendTransaction',
	'eth_sendRawTransaction',
	'eth_simulateV1',
	'evm_mine',
	'anvil_mine',
	'hardhat_mine',
])

/**
 * Return whether a raw JSON-RPC request, notification or batch calls a method that executes EVM code.
 * @param {string} json Raw JSON-RPC request, notification, or batch.
 * @returns {boolean}
 */
export const executesConsoleLogMethod = (json) => {
	try {
		const request = JSON.parse(json)
		return Array.isArray(request)
			? request.some((item) => CONSOLE_LOG_METHODS.has(item?.method))
			: CONSOLE_LOG_METHODS.has(request?.method)
	} catch {
		// The backend owns the parse error response. No method ran.
		return false
	}
}

/**
 * Pass one message to the configured handler. An async handler's rejection is reported instead of
 * becoming an unhandled rejection.
 * @param {true | import('./ConsoleLogHandler.js').ConsoleLogHandler} consoleLog
 * @param {import('./ConsoleLogEvent.js').ConsoleLogEvent} event
 * @param {(error: unknown) => void} reportError
 */
const deliver = (consoleLog, event, reportError) => {
	if (typeof consoleLog !== 'function') {
		console.info(event.message)
		return
	}
	const returned = /** @type {unknown} */ (consoleLog(event.message, { calldata: event.calldata, args: event.args }))
	const then =
		returned !== null && (typeof returned === 'object' || typeof returned === 'function')
			? /** @type {{then?: unknown}} */ (returned).then
			: undefined
	if (typeof then === 'function') then.call(returned, undefined, reportError)
}

/**
 * Create the engine's Hardhat `console.log` drain. Each `drain()` reads `tevm_drainConsoleLogs`,
 * emits a `consoleLog` event per decoded message and passes it to the handler. A backend that
 * answers -32601 predates console capture, so later drains do nothing.
 * @param {{
 *   consoleLog: import('./ZevmEngine.js').ZevmEngineOptions['consoleLog']
 *   execute: (request: import('./ZevmEngine.js').EngineRequest) => Promise<import('./ZevmEngine.js').JsonValue>
 *   events: import('./ZevmEngine.js').ZevmEngine['events']
 *   reportError: (error: unknown) => void
 * }} context
 * @returns {{ drain: () => Promise<void>; isSupported: () => boolean }}
 * @example
 * import { createConsoleLogDrain } from './createConsoleLogDrain.js'
 * const logs = createConsoleLogDrain({ consoleLog: true, execute, events, reportError })
 * await logs.drain()
 */
export const createConsoleLogDrain = ({ consoleLog, execute, events, reportError }) => {
	let supported = Boolean(consoleLog)
	const drain = async () => {
		if (!supported || !consoleLog) return
		/** @type {import('./ZevmEngine.js').JsonValue} */
		let entries
		try {
			entries = await execute({ method: 'tevm_drainConsoleLogs', params: [] })
		} catch (error) {
			if (!(error instanceof NativeRpcError && error.code === -32601)) throw error
			supported = false
			return
		}
		if (!Array.isArray(entries) || entries.length === 0) return
		// The decoder brings in viem and the utility barrel. Only load it when there is output.
		const { decodeHardhatConsoleLog } = await import('@tevm/utils')
		for (const calldata of entries) {
			if (typeof calldata !== 'string') continue
			const decoded = decodeHardhatConsoleLog(/** @type {`0x${string}`} */ (calldata))
			if (!decoded) continue
			/** @type {import('./ConsoleLogEvent.js').ConsoleLogEvent} */
			const event = {
				message: decoded.formatted,
				signature: decoded.signature,
				calldata: /** @type {`0x${string}`} */ (calldata),
				args: decoded.args,
			}
			const handlerEvent = { ...event, args: [...decoded.args] }
			events.emit('consoleLog', event)
			// A throwing handler must not drop the remaining drained messages.
			try {
				deliver(consoleLog, handlerEvent, reportError)
			} catch (error) {
				reportError(error)
			}
		}
	}
	return { drain, isSupported: () => supported }
}
