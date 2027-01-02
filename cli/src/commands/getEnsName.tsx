import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Reverse-resolve an address to an ENS name\nExample: tevm get-ens-name --address 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045 --rpc https://eth.llamarpc.com --run'

const optionDescriptions = {
	address: 'Ethereum address to lookup (env: TEVM_ADDRESS)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	blockNumber: 'Block number to query at (env: TEVM_BLOCK_NUMBER)',
	universalResolverAddress: 'Address of ENS Universal Resolver (env: TEVM_UNIVERSAL_RESOLVER_ADDRESS)',
}

export const args = z.tuple([])
export const options = z.object({
	address: strOpt(optionDescriptions.address),
	...createBlockOptions(),
	universalResolverAddress: strOpt(optionDescriptions.universalResolverAddress),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

export default function GetEnsName({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getEnsName',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = {
				address: directInput(enhancedOptions, 'address', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'),
			}
			const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
			if (blockNumber !== undefined) params['blockNumber'] = blockNumber
			else if (enhancedOptions['blockTag']) params['blockTag'] = enhancedOptions['blockTag']
			if (enhancedOptions['universalResolverAddress']) {
				params['universalResolverAddress'] = enhancedOptions['universalResolverAddress']
			}
			return params
		},
		executeAction: async (client, params) => client.getEnsName(params),
	})

	if (actionResult.editorActive) return null
	const addr = typeof actionResult.options['address'] === 'string' ? actionResult.options['address'] : undefined
	const shortAddr = addr ? `${addr.substring(0, 6)}...${addr.substring(38)}` : '0xd8dA...6045'
	return (
		<CliAction
			{...actionResult}
			targetName={`address ${shortAddr}`}
			successMessage="ENS name retrieved successfully!"
		/>
	)
}
