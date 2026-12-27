// Exact ABI-resolution hunk with explicit harness wrapper.
import { InvalidParamsError } from '@tevm/errors'
import { parseAbi, formatAbi } from '@tevm/utils'
export const resolve = ({ humanReadableAbi }) => {
	const abi = parseAbi(/**@type any*/ (humanReadableAbi))
return { abi, humanReadableAbi }
}
