/**
 * Stands in for `@evmts/zevm/browser` in the bundle. tevm's own code is
 * unchanged and still picks its WASM backend; this module supplies the already
 * compiled reactor, records each JSON-RPC exchange, and can trace one chosen
 * execution against the state it is about to run on.
 */
import { createWasmBackend as createReactor } from '@evmts/zevm-real/browser'

export { createWasmLightClient } from '@evmts/zevm-real/browser'

/** Requests that run EVM code and can therefore be stepped through. */
export const EXECUTIONS = new Set(['eth_call', 'eth_sendTransaction', 'debug_traceCall', 'debug_traceTransaction'])

const session = { module: undefined, fetch: undefined, onRpc: undefined, traceAt: -1, onTrace: undefined, executions: 0, engines: 0 }

/** Configure the next sample run. A worker runs one sample, so one session is enough. */
export const beginSession = (options) => Object.assign(session, { traceAt: -1, onTrace: undefined, executions: 0, engines: 0 }, options)

const parse = (text) => (text === null ? null : JSON.parse(text))
const traceRequest = ([transaction, block, overrides]) =>
	JSON.stringify({
		jsonrpc: '2.0',
		id: 1,
		method: 'debug_traceCall',
		params: [
			transaction,
			block ?? 'latest',
			{ enableMemory: true, ...(overrides === undefined ? {} : { stateOverrides: overrides }) },
		],
	})

export const createWasmBackend = async (options = {}) => {
	const inner = await createReactor({
		...options,
		...(options.wasm === undefined ? { wasm: session.module } : {}),
		...(options.fetch === undefined && session.fetch ? { fetch: session.fetch } : {}),
	})
	const engine = session.engines++
	const record = (request, execution, started, text) => {
		session.onRpc?.({ engine, request, execution, response: parse(text), ms: performance.now() - started })
		return text
	}
	return {
		rpc(json) {
			const request = JSON.parse(json)
			const execution = EXECUTIONS.has(request.method) ? session.executions++ : undefined
			const run = () => {
				const started = performance.now()
				const text = inner.rpc(json)
				if (typeof text?.then === 'function') return text.then((value) => record(request, execution, started, value))
				return record(request, execution, started, text)
			}
			if (execution === undefined || execution !== session.traceAt) return run()
			// The sample asked for a trace itself: show that one.
			if (request.method.startsWith('debug_'))
				return Promise.resolve(run()).then((text) => {
					session.onTrace?.(parse(text), request)
					return text
				})
			return Promise.resolve(inner.rpc(traceRequest(request.params ?? []))).then((text) => {
				session.onTrace?.(parse(text), request)
				return run()
			})
		},
		close: () => inner.close(),
	}
}
