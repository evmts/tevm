import { encodeFunctionData, parseAbi, toFunctionSignature } from 'viem'
import { coerceAbiValue } from './coerceAbiValue.js'

/**
 * Resolves one ABI function overload against JSON arguments and encodes its calldata.
 *
 * @param {ReadonlyArray<unknown> | undefined} suppliedAbi - JSON ABI, when the agent supplied one.
 * @param {string | undefined} signature - Human-readable function signature.
 * @param {string | undefined} suppliedName - Function name used to pick from the ABI.
 * @param {unknown[]} args - JSON arguments.
 * @returns {{abi: [import('viem').AbiFunction], functionName: string, data: `0x${string}`}} The selected overload and calldata.
 *
 * @example
 * ```js
 * import { resolveFunction } from './resolveFunction.js'
 *
 * const { data } = resolveFunction(undefined, 'balanceOf(address)', undefined, ['0x...'])
 * ```
 */
export const resolveFunction = (suppliedAbi, signature, suppliedName, args) => {
	const trimmed = signature?.trim()
	const normalizedSignature = trimmed
		? /^function\s+/.test(trimmed)
			? trimmed.replace(/^function\s+/, 'function ')
			: `function ${trimmed}`
		: undefined
	/** @type {import('viem').Abi} */
	const parsed = normalizedSignature ? parseAbi([normalizedSignature]) : []
	const abi = /** @type {import('viem').Abi} */ (suppliedAbi ?? parsed)
	const functions = /** @type {import('viem').AbiFunction[]} */ (
		abi.filter((item) => item && typeof item === 'object' && item.type === 'function' && typeof item.name === 'string')
	)
	const names = new Set(functions.map((item) => item.name))
	const signed = /** @type {import('viem').AbiFunction | undefined} */ (parsed[0])
	const functionName = suppliedName ?? signed?.name ?? (names.size === 1 ? functions[0]?.name : undefined)
	if (!functionName) throw new Error('functionName is required when the ABI contains more than one function')
	const candidates = functions.filter(
		(item) =>
			item.name === functionName &&
			Array.isArray(item.inputs) &&
			(!signed || toFunctionSignature(item) === toFunctionSignature(signed)),
	)
	if (!candidates.length) throw new Error(`Function "${functionName}" was not found in the supplied ABI`)
	const arityMatches = candidates.filter((entry) => entry.inputs.length === args.length)
	/** @type {Array<{abi: [import('viem').AbiFunction], functionName: string, data: `0x${string}`}>} */
	const matches = []
	for (const entry of arityMatches) {
		try {
			const values = args.map((value, index) => coerceAbiValue(value, /** @type {never} */ (entry.inputs[index])))
			const data = encodeFunctionData({ abi: [entry], functionName, args: values })
			matches.push({ abi: [entry], functionName, data })
		} catch (error) {
			if (arityMatches.length === 1) throw error
		}
	}
	if (matches.length > 1) throw new Error(`Ambiguous overload for ${functionName}. Provide its exact signature.`)
	const match = matches[0]
	if (!match) throw new Error(`No overload of ${functionName} accepts the supplied arguments`)
	return match
}
