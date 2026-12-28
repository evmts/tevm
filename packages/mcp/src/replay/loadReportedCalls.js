import { z } from 'zod'

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/)
const bytes = z.string().regex(/^0x(?:[0-9a-fA-F]{2})*$/)
const quantity = z.string().regex(/^0x[0-9a-fA-F]{1,64}$/)

const frame = z.object({
	type: z.string().regex(/^[A-Z0-9]{1,20}$/),
	from: address,
	to: address.optional(),
	gas: quantity,
	gasUsed: quantity,
	input: bytes,
	output: bytes.optional(),
	// Only known words of the error are shown, so its text needs no other check.
	error: z.string().optional(),
	get calls() {
		return z.array(frame).optional()
	},
})

/**
 * Loads the call tree of a mined transaction from the endpoint's own trace. It explains a failure that the local engine
 * cannot reproduce, for example in a contract that the chain's node runs itself.
 *
 * @param {(method: string, params: unknown[]) => Promise<any>} request - JSON-RPC caller.
 * @param {import('viem').Hex} hash - Transaction hash.
 * @returns {Promise<import('./types.js').CallFrame | undefined>} `undefined` when the endpoint has no usable trace.
 *
 * @example
 * ```js
 * import { loadReportedCalls } from './loadReportedCalls.js'
 *
 * const frame = await loadReportedCalls(request, hash)
 * ```
 */
export const loadReportedCalls = async (request, hash) => {
	const trace = await request('debug_traceTransaction', [hash, { tracer: 'callTracer' }]).catch(() => undefined)
	const parsed = frame.safeParse(trace)
	return parsed.success ? /** @type {import('./types.js').CallFrame} */ (parsed.data) : undefined
}
