import { formatAbi } from '@tevm/utils'

/**
 * Shared factory generating monomorphic, prototype-safe action creators for contract functions.
 * Groups overloaded functions once per name, precomputes `actionAbi` (`[...overloads, ...errors]`)
 * and `humanReadableAbi`, and keeps identical property insertion order across read and write actions.
 *
 * @param {{
 *   methods: import('@tevm/utils').Abi
 *   errors: import('@tevm/utils').Abi
 *   mutabilities: ReadonlySet<string>
 *   address?: import('@tevm/utils').Address | undefined
 *   code?: import('@tevm/utils').Hex | undefined
 * }} params
 * @returns {Record<string, unknown>}
 */
export const createFunctionActionCreators = ({ methods, errors, mutabilities, address, code }) => {
	/** @type {Map<string, Array<import('@tevm/utils').AbiFunction>>} */
	const byName = new Map()
	for (const item of methods) {
		if (item.type !== 'function') continue
		const fn = /** @type {import('@tevm/utils').AbiFunction} */ (item)
		if (!mutabilities.has(fn.stateMutability)) continue
		const existing = byName.get(fn.name)
		if (existing) existing.push(fn)
		else byName.set(fn.name, [fn])
	}
	/** @type {Record<string, unknown>} */
	const result = Object.create(null)
	for (const [functionName, overloads] of byName) {
		const actionAbi = /** @type {import('@tevm/utils').Abi} */ (Object.freeze([...overloads, ...errors]))
		const humanReadableAbi = formatAbi(overloads)
		/**
		 * Creates an action payload for a contract function call.
		 * @param {...unknown} args
		 */
		const creator = (...args) => {
			/** @type {{
			 *   abi: import('@tevm/utils').Abi
			 *   humanReadableAbi: ReadonlyArray<string>
			 *   functionName: string
			 *   address?: import('@tevm/utils').Address
			 *   to?: import('@tevm/utils').Address
			 *   code?: import('@tevm/utils').Hex
			 *   args?: Array<unknown>
			 * }} */
			const action = {
				abi: actionAbi,
				humanReadableAbi,
				functionName,
			}
			if (address !== undefined) {
				action.address = address
				action.to = address
			}
			if (code !== undefined) action.code = code
			// viem and wagmi reject undefined or [] args, so omit args when none are passed.
			if (args.length > 0) action.args = args
			return action
		}
		creator.abi = overloads
		creator.functionName = functionName
		creator.humanReadableAbi = humanReadableAbi
		if (code !== undefined) creator.code = code
		if (address !== undefined) Object.assign(creator, { address, to: address })
		result[functionName] = creator
	}
	return result
}
