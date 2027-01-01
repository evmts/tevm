import { createFlightJournal } from './createFlightJournal.js'
import { runFlight, validateFlight } from './runFlight.js'

/**
 * Wrap a TEVM engine so its existing HTTP, WebSocket and IPC servers accept flights.
 * All other JSON-RPC text reaches the engine unchanged. A flight holds the engine exclusively, so
 * no other request sent through this wrapper can observe or be erased by a rollback.
 * @param {import('@tevm/node').ZevmEngine} engine
 * @param {{ maxSteps?: number; maxEntries?: number; maxBytes?: number }} [options]
 * @returns {import('@tevm/node').ZevmEngine}
 * @example
 * import { createMemoryClient } from '@tevm/memory-client'
 * import { createServer } from '@tevm/server'
 * const { transport } = createMemoryClient()
 * createServer({ transport: { tevm: createFlightEngine(transport.tevm) } }).listen(8545, '127.0.0.1')
 */
export function createFlightEngine(engine, { maxSteps = 1024, maxEntries = 1024, maxBytes = 16 * 1024 * 1024 } = {}) {
	const journal = createFlightJournal({ maxEntries, maxBytes })
	/** @type {Promise<unknown>} */
	let tail = Promise.resolve()
	/**
	 * @template T
	 * @param {() => Promise<T>} work
	 * @returns {Promise<T>}
	 */
	const exclusive = (work) => {
		const result = tail.then(work)
		tail = result.catch(() => {})
		return result
	}

	/** @param {{ id?: unknown; method: string; params?: any }} message */
	const answer = async ({ id = null, method, params }) => {
		const prefix = `{"jsonrpc":"2.0","id":${JSON.stringify(id)},`
		if (method === 'tevm_openFlights') return `${prefix}"result":${JSON.stringify(journal.horizon())}}`
		const flight = params?.[0]
		const invalid = validateFlight(flight, maxSteps)
		if (invalid) return `${prefix}"error":${JSON.stringify({ code: -32602, message: `Invalid flight: ${invalid}` })}}`
		const outcome = await journal.once(flight, () =>
			exclusive(() => runFlight(flight, engine.request)).then(
				(value) => JSON.stringify(value),
				(error) =>
					JSON.stringify({ ok: false, step: 0, error: { code: -32603, message: String(error) }, rolledBack: false }),
			),
		)
		return `${prefix}"result":{"issued":${journal.horizon().issued},"outcome":${outcome}}}`
	}

	return {
		...engine,
		request: (request) => exclusive(() => engine.request(request)),
		rpc: (json) => {
			if (typeof json === 'string' && /"tevm_(open|run)Flights?"/.test(json)) {
				try {
					const message = JSON.parse(json)
					if (message?.method === 'tevm_openFlights' || message?.method === 'tevm_runFlight') return answer(message)
				} catch {
					/* The native parser returns the JSON-RPC parse error. */
				}
			}
			return exclusive(() => engine.rpc(json))
		},
	}
}
