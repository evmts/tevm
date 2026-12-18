import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Estimate EIP-1559 gas fees\nExample: tevm estimate-fees-per-gas --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	type: 'Transaction type (env: TEVM_TYPE)',
}

export const args = z.tuple([])
export const options = z.object({
	type: strOpt(optionDescriptions.type),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = { type: 'eip1559', rpc: 'http://localhost:8545' }

export default function EstimateFeesPerGas({ options }: Props) {
	const actionResult = useAction({
		actionName: 'estimateFeesPerGas',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) =>
			enhancedOptions['type'] ? { type: enhancedOptions['type'] } : {},
		executeAction: async (client, params) => client.estimateFeesPerGas(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`fees for ${String(actionResult.options['type'] || 'eip1559')} transactions`}
			successMessage="Fee estimation completed successfully!"
		/>
	)
}
