import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { directInput } from '../utils/direct-input.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Get a transaction by hash\nExample: tevm get-transaction --hash 0x4d9f610e4fe3d6514c29a51b5782283eb00d756766386956516a9d1f70253e17 --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	hash: 'Transaction hash to get information for (env: TEVM_HASH)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])
export const options = z.object({
	hash: strOpt(optionDescriptions.hash),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
}

export default function GetTransaction({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getTransaction',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => ({
			hash: directInput(enhancedOptions, 'hash', '0x0000000000000000000000000000000000000000000000000000000000000000'),
		}),
		executeAction: async (client, params) => client.getTransaction(params),
	})

	if (actionResult.editorActive) return null
	const hash = typeof actionResult.options['hash'] === 'string' ? actionResult.options['hash'] : undefined
	return (
		<CliAction
			{...actionResult}
			targetName={`transaction ${hash ? `${hash.substring(0, 10)}...` : '0x0000...0000'}`}
			successMessage="Transaction details retrieved successfully!"
		/>
	)
}
