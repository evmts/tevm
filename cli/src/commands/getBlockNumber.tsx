import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseNonNegativeSafeInt } from '../utils/cli-parsers.js'
import { createCommonOptions, numOpt } from '../utils/options.js'

export const description =
	'Get the current block number\nExample: tevm get-block-number --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	cacheTime: 'Time in milliseconds to cache the result (env: TEVM_CACHE_TIME)',
}

export const args = z.tuple([])

export const options = z.object({
	cacheTime: numOpt(optionDescriptions.cacheTime),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	cacheTime: 0,
	rpc: 'http://localhost:8545',
}

export default function GetBlockNumber({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getBlockNumber',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => ({
			...(enhancedOptions['cacheTime'] !== undefined
				? { cacheTime: parseNonNegativeSafeInt(enhancedOptions['cacheTime'], 'cacheTime') }
				: {}),
		}),
		executeAction: async (client, params) => client.getBlockNumber(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName="current block number"
			successMessage="Block number retrieved successfully!"
		/>
	)
}
