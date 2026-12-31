import { decodeReason, indexContracts } from './explainRevert.js'
import { createLabeler } from './label.js'

/** A: the text a developer sees today when `client.tevmCall` rejects. */
export const today = (client, call) =>
	client
		.tevmCall({
			...call,
			...(call.value ? { value: BigInt(call.value) } : {}),
			...(call.gas ? { gas: BigInt(call.gas) } : {}),
		})
		.then(
			() => undefined,
			(error) => error.message,
		)

/**
 * B: the best report the current stack can give without new analysis. Decodes the revert with every known ABI and
 * follows failed frames of the native `callTracer` down to the deepest one.
 */
export async function decodedTrace(client, call, options = {}) {
	const contracts = indexContracts(options.contracts)
	const abi = Object.values(contracts).flatMap((c) => c.abi ?? [])
	const label = createLabeler(contracts, call)
	const root = await client.request({ method: 'debug_traceCall', params: [call, 'latest', { tracer: 'callTracer' }] })
	if (!root.error) return undefined
	const name = (f) => {
		const fn = label.info(f.to)?.selectors?.[f.input?.slice(0, 10)]
		return `${label.contractName(f.to)}.${fn?.name ?? f.input?.slice(0, 10)}`
	}
	const path = [root]
	for (let f = root; (f = [...(f.calls ?? [])].reverse().find((c) => c.error)); ) path.push(f)
	const deepest = path.at(-1)
	const lines = [
		`Reverted: ${decodeReason(root.output ?? '0x', abi, root.error)}`,
		`  at ${path.map(name).join(' > ')} (${deepest.to})`,
	]
	if (path.length > 1) lines.push(`  inner: ${decodeReason(deepest.output ?? '0x', abi, deepest.error)}`)
	return lines.join('\n')
}
