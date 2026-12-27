// Exact creator-body replay; factory wrapper supplied by test harness.
import { formatAbi } from '@tevm/utils'
export const replay = ({ methods, errors, address, code }, method) => {
				const creator = (...args) => {
					// Handle case where there is an overload
					// TODO: make this more efficient
					const methodAbi = methods
						.filter(
							(m) =>
								/**@type {import('@tevm/utils').AbiFunction}*/ (m).name ===
								/**@type {import('@tevm/utils').AbiFunction}*/ (method).name,
						)
						.concat(errors)
					const maybeArgs = args.length > 0 ? { args } : {}
					return {
						abi: methodAbi,
						humanReadableAbi: formatAbi([method]),
						functionName: /**@type {import('@tevm/utils').AbiFunction}*/ (method).name,
						...(code !== undefined ? { code } : {}),
						...(address !== undefined ? { address, to: address } : {}),
						...maybeArgs,
					}
				}
return creator
}
