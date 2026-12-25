import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Resolve an ENS name to an address\nExample: tevm get-ens-address --name vitalik.eth --rpc https://eth.llamarpc.com --run'

const optionDescriptions = {
	name: 'ENS name to resolve (env: TEVM_NAME)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	blockNumber: 'Block number to query at (env: TEVM_BLOCK_NUMBER)',
	universalResolverAddress: 'Address of ENS Universal Resolver (env: TEVM_UNIVERSAL_RESOLVER_ADDRESS)',
}

export const args = z.tuple([])
export const options = z.object({
	name: strOpt(optionDescriptions.name),
	...createBlockOptions(),
	universalResolverAddress: strOpt(optionDescriptions.universalResolverAddress),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

export default function GetEnsAddress({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getEnsAddress',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = { name: directInput(enhancedOptions, 'name', 'vitalik.eth') }
			const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
			if (blockNumber !== undefined) params['blockNumber'] = blockNumber
			else if (enhancedOptions['blockTag']) params['blockTag'] = enhancedOptions['blockTag']
			if (enhancedOptions['universalResolverAddress']) {
				params['universalResolverAddress'] = enhancedOptions['universalResolverAddress']
			}
			return params
		},
		executeAction: async (client, params) => client.getEnsAddress(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`ENS name ${String(actionResult.options['name'] || 'vitalik.eth')}`}
			successMessage="ENS address resolved successfully!"
		/>
	)
}
