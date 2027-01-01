import { resolveExpression } from './resolveExpression.js'

/** Methods that change nothing, so a flight made only of them needs no snapshot. */
const READ_ONLY =
	/^(eth_(call|get\w+|accounts|blockNumber|chainId|estimateGas|gasPrice|feeHistory|createAccessList|simulateV1)|debug_trace\w+|net_\w+|web3_\w+)$/
/** Methods that would invalidate the flight's own snapshot or depend on the connection. */
const FORBIDDEN = /^(evm_(snapshot|revert)|(anvil|hardhat)_(reset|loadState)|tevm_\w*[fF]light\w*|eth_(un)?subscribe)$/

/** @param {unknown} error */
const describeError = (error) => {
	const { code, message, data } = /** @type {{ code?: unknown; message?: unknown; data?: unknown }} */ (error ?? {})
	return {
		code: typeof code === 'number' ? code : -32000,
		message: typeof message === 'string' ? message : String(error),
		...(data === undefined ? {} : { data }),
	}
}

/**
 * @param {{ method?: string; params?: unknown; check?: unknown[]; message?: string }} step
 * @param {unknown[]} results
 * @param {(request: any) => Promise<unknown>} request
 */
const runStep = async (step, results, request) => {
	if (step.check) {
		const [actual, expected] = /** @type {unknown[]} */ (resolveExpression(step.check, results))
		if (JSON.stringify(actual) !== JSON.stringify(expected))
			throw new Error(
				`${step.message ?? 'Check failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
			)
		return null
	}
	return request({ method: step.method, params: resolveExpression(step.params ?? [], results) })
}

/**
 * Reject malformed flights before anything runs.
 * @param {any} flight
 * @param {number} maxSteps
 */
export function validateFlight(flight, maxSteps) {
	if (!flight || typeof flight !== 'object') return 'expected a flight object'
	if (typeof flight.id !== 'string' || flight.id.length < 16 || flight.id.length > 128) return 'invalid flight id'
	if (typeof flight.epoch !== 'string' || !Number.isSafeInteger(flight.since)) return 'invalid flight horizon'
	if (!Array.isArray(flight.steps) || !Array.isArray(flight.out)) return 'expected steps and out arrays'
	if (flight.steps.length > maxSteps) return `a flight may have at most ${maxSteps} steps`
	for (const [index, step] of flight.steps.entries()) {
		if (Array.isArray(step?.check) && step.check.length === 2) continue
		if (typeof step?.method !== 'string') return `step ${index} has no method`
		if (FORBIDDEN.test(step.method)) return `step ${index} may not use ${step.method}`
	}
	return undefined
}

/**
 * Run the steps in order. When a step fails, restore the state from before the first step.
 * @param {{ steps: any[]; out: unknown[] }} flight
 * @param {(request: any) => Promise<unknown>} request
 */
export async function runFlight(flight, request) {
	/** @type {unknown[]} */
	const results = []
	/** @type {unknown} */
	let snapshot
	try {
		if (flight.steps.some((step) => step.method && !READ_ONLY.test(step.method)))
			snapshot = await request({ method: 'evm_snapshot', params: [] })
		for (const step of flight.steps) results.push(await runStep(step, results, request))
		return { ok: true, value: resolveExpression(flight.out, results) }
	} catch (error) {
		let rolledBack = true
		if (snapshot !== undefined)
			rolledBack = await request({ method: 'evm_revert', params: [snapshot] }).then(
				(reverted) => reverted === true,
				() => false,
			)
		return { ok: false, step: results.length, error: describeError(error), rolledBack }
	}
}
