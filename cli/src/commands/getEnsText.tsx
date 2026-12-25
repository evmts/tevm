import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Get an ENS text record\nExample: tevm get-ens-text --name vitalik.eth --key url --rpc https://eth.llamarpc.com --run'

const optionDescriptions = {
	name: 'ENS name to lookup (env: TEVM_NAME)',
	key: 'Text record key to retrieve (env: TEVM_KEY)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	blockNumber: 'Block number to query at (env: TEVM_BLOCK_NUMBER)',
	universalResolverAddress: 'Address of ENS Universal Resolver (env: TEVM_UNIVERSAL_RESOLVER_ADDRESS)',
}

export const args = z.tuple([])
export const options = z.object({
	name: strOpt(optionDescriptions.name),
	key: strOpt(optionDescriptions.key),
	...createBlockOptions(),
	universalResolverAddress: strOpt(optionDescriptions.universalResolverAddress),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

export default function GetEnsText({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getEnsText',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = {
				name: directInput(enhancedOptions, 'name', 'vitalik.eth'),
				key: directInput(enhancedOptions, 'key', 'url'),
			}
			const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
			if (blockNumber !== undefined) params['blockNumber'] = blockNumber
			else if (enhancedOptions['blockTag']) params['blockTag'] = enhancedOptions['blockTag']
			if (enhancedOptions['universalResolverAddress']) {
				params['universalResolverAddress'] = enhancedOptions['universalResolverAddress']
			}
			return params
		},
		executeAction: async (client, params) => client.getEnsText(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`${String(actionResult.options['key'] || 'url')} record for ${String(actionResult.options['name'] || 'vitalik.eth')}`}
			successMessage="ENS text record retrieved successfully!"
		/>
	)
}
