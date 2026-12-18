import { toHex } from 'viem'
import { decodeRevertReason } from './decodeRevertReason.js'
import { defaultSender } from './defaultSender.js'
import { resolveFunction } from './resolveFunction.js'
import { rpc } from './rpc.js'
import { SnapshotRestoreError } from './SnapshotRestoreError.js'
import { traceFallback } from './traceFallback.js'

/**
 * @typedef {{address: `0x${string}`, data?: `0x${string}`, abi?: ReadonlyArray<unknown>, signature?: string, functionName?: string, args: unknown[], from?: `0x${string}`, value?: string, gasLimit?: string, maxSteps: number, tracer: 'structLogger' | 'callTracer' | 'prestateTracer', diffMode: boolean}} TraceInput
 */

/**
 * @typedef {{to: `0x${string}`, data: `0x${string}`, from?: `0x${string}`, value?: `0x${string}`, gas?: `0x${string}`}} RpcCallParams
 */

/**
 * Bounds a struct log to its first 70% and last 30% of `maxSteps`.
 *
 * @param {{failed: boolean, returnValue: string, gas: string | number, structLogs: unknown[]}} result - Native struct log.
 * @param {TraceInput} args - Trace input.
 */
const summarizeStructLog = (result, args) => {
	const steps = result.structLogs
	const headCount = Math.ceil(args.maxSteps * 0.7)
	const tailCount = args.maxSteps - headCount
	const selectedSteps =
		steps.length <= args.maxSteps
			? steps
			: [...steps.slice(0, headCount), ...(tailCount > 0 ? steps.slice(-tailCount) : [])]
	const returnValue = result.returnValue.startsWith('0x') ? result.returnValue : `0x${result.returnValue}`
	const errors = result.failed ? [{ name: 'ExecutionError', message: 'Execution reverted or failed' }] : []
	return {
		tracer: 'structLogger',
		failed: result.failed,
		errors,
		revertReason: result.failed ? decodeRevertReason(returnValue, args.abi) : undefined,
		gasUsed: result.gas,
		returnValue,
		totalSteps: steps.length,
		returnedSteps: selectedSteps.length,
		omittedSteps: Math.max(0, steps.length - selectedSteps.length),
		truncation:
			steps.length > args.maxSteps
				? { headSteps: headCount, tailSteps: tailCount, omittedMiddle: steps.length - args.maxSteps }
				: undefined,
		steps: selectedSteps,
	}
}

/**
 * Reports whether a JSON-RPC failure is ZEVM's `-32602 Invalid params`, its answer for an unsupported tracer.
 *
 * @param {unknown} error - Native failure.
 * @returns {boolean} True for invalid-params failures.
 */
const isInvalidParams = (error) => {
	const failure = /** @type {{code?: unknown, message?: unknown}} */ (error ?? {})
	return failure.code === -32602 || /invalid params/i.test(String(failure.message ?? error))
}

/**
 * Replays a call inside a reverted snapshot for a tracer the engine rejected.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {TraceInput & {tracer: 'callTracer' | 'prestateTracer'}} args - Trace input.
 * @param {RpcCallParams} params - JSON-RPC call object.
 * @param {string} diagnostic - Why the native tracer was skipped.
 */
const replayTrace = async (client, args, params, diagnostic) => {
	try {
		const from = params.from ?? (await defaultSender(client))
		const call = {
			from,
			to: args.address,
			data: params.data,
			...(params.value ? { value: BigInt(params.value) } : {}),
			...(params.gas ? { gas: BigInt(params.gas) } : {}),
		}
		const options = { tracer: args.tracer, diffMode: args.diffMode, params: { ...params, from } }
		const traced = await traceFallback(client, call, options)
		const revertReason = traced.failed ? decodeRevertReason(traced.returnData, args.abi) : undefined
		return { source: 'snapshotReplay', diagnostic, failed: traced.failed, revertReason, result: traced.result }
	} catch (error) {
		if (error instanceof SnapshotRestoreError) throw error
		const reason = error instanceof Error ? error.message.split('\n')[0] : String(error)
		return { source: 'unavailable', supported: false, diagnostic: `${diagnostic}, but the replay failed: ${reason}` }
	}
}

/**
 * Probes `eth_call` outcome for native `prestateTracer`, whose response carries `{ pre, post }` without `error`/`output`.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client
 * @param {RpcCallParams} params
 * @param {ReadonlyArray<unknown> | undefined} abi
 */
const probePrestateOutcome = async (client, params, abi) => {
	try {
		await rpc(client, 'eth_call', [params, 'latest'])
		return { failed: false, revertReason: undefined }
	} catch (error) {
		const failure = /** @type {{data?: unknown}} */ (error ?? {})
		return { failed: true, revertReason: decodeRevertReason(failure.data, abi) }
	}
}

/**
 * Runs a non-default tracer natively. Falls back to a snapshot replay only when the engine answers
 * `Invalid params` for the tracer while `eth_call` accepts the same call object; any other failure is rethrown.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {TraceInput & {tracer: 'callTracer' | 'prestateTracer'}} args - Trace input.
 * @param {RpcCallParams} params - JSON-RPC call object.
 */
const traceWithTracer = async (client, args, params) => {
	const config = {
		tracer: args.tracer,
		tracerConfig: args.tracer === 'callTracer' ? { withLog: true } : { diffMode: args.diffMode },
	}
	const base = { tracer: args.tracer, ...(args.tracer === 'prestateTracer' ? { diffMode: args.diffMode } : {}) }
	try {
		const result = /** @type {{error?: string, output?: string} | null} */ (
			await rpc(client, 'debug_traceCall', [params, 'latest', config])
		)
		if (args.tracer === 'prestateTracer') {
			const outcome = await probePrestateOutcome(client, params, args.abi)
			return { ...base, source: 'native', ...outcome, result }
		}
		const failed = Boolean(result && typeof result === 'object' && result.error)
		const revertReason = failed && result ? decodeRevertReason(result.output, args.abi) : undefined
		return { ...base, source: 'native', failed, revertReason, result }
	} catch (error) {
		if (!isInvalidParams(error)) throw error
		const callRejected = await rpc(client, 'eth_call', [params, 'latest']).then(() => false, isInvalidParams)
		if (callRejected) throw error
	}
	const diagnostic = `debug_traceCall does not support ${args.tracer} (Invalid params); traced by mining the call inside a reverted snapshot`
	return { ...base, ...(await replayTrace(client, args, params, diagnostic)) }
}

/**
 * Traces a contract call with the struct logger, call tracer, or prestate tracer.
 * Failing calls return their trace and decoded revert reason instead of throwing.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {TraceInput} args - Validated `evm_trace_call` input.
 * @returns {Promise<Record<string, unknown>>} A bounded, JSON-ready trace summary.
 *
 * @example
 * ```js
 * import { traceCall } from './traceCall.js'
 *
 * const trace = await traceCall(client, { address, signature: 'value()', args: [], maxSteps: 200, tracer: 'callTracer', diffMode: false })
 * ```
 */
export const traceCall = async (client, args) => {
	const data = args.data ?? resolveFunction(args.abi, args.signature, args.functionName, args.args).data
	/** @type {RpcCallParams} */
	const params = {
		to: args.address,
		data,
		...(args.from ? { from: args.from } : {}),
		...(args.value ? { value: toHex(BigInt(args.value)) } : {}),
		...(args.gasLimit ? { gas: toHex(BigInt(args.gasLimit)) } : {}),
	}
	if (args.tracer !== 'structLogger') return traceWithTracer(client, { ...args, tracer: args.tracer }, params)
	const result = /** @type {{failed: boolean, returnValue: string, gas: string | number, structLogs: unknown[]}} */ (
		await rpc(client, 'debug_traceCall', [params, 'latest', {}])
	)
	return summarizeStructLog(result, args)
}
