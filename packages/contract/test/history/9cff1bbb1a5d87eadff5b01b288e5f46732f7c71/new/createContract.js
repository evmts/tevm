// Exact ABI-resolution hunk with explicit harness wrapper.
import { InvalidParamsError } from '@tevm/errors'
import { parseAbi, formatAbi } from '@tevm/utils'
export const resolve = ({ abi: _abi, humanReadableAbi: _humanReadableAbi }) => {
	const { abi, humanReadableAbi } = (() => {
		if (_abi) {
			return { abi: _abi, humanReadableAbi: formatAbi(_abi) }
		}
		if (_humanReadableAbi) {
			return { abi: parseAbi(_humanReadableAbi), humanReadableAbi: _humanReadableAbi }
		}
		throw new InvalidParamsError('Must provide either humanReadableAbi or abi', {
			docsPath: 'https://tevm.sh/learn/contracts/',
		})
	})()
return { abi, humanReadableAbi }
}
