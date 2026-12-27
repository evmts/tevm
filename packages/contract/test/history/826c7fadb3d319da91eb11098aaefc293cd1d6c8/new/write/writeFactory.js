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
								/**@type {import('@tevm/utils').AbiFunction}*/ (method)?.name,
						)
						.concat(errors)
					// viem and wagmi barf if we pass in undefined or [] for args so do this to accommodate viem and wagmi
					const maybeArgs = args.length > 0 ? { args } : {}
					return {
						abi: methodAbi,
						humanReadableAbi: formatAbi([method]),
						functionName: /**@type {import('@tevm/utils').AbiFunction}*/ (method).name,
						...(address !== undefined ? { address, to: address } : {}),
						...(code !== undefined ? { code } : {}),
						...maybeArgs,
					}
				}
return creator
}
