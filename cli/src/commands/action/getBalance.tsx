import { z } from 'zod'
import CliAction from '../../components/CliAction.js'
import { useAction } from '../../hooks/useAction.js'
import type { CliActionOptions } from '../../utils/action-types.js'
import { parseOptionalBigInt } from '../../utils/cli-parsers.js'
import { directInput } from '../../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../../utils/options.js'

export const description =
	'Get an account Ether balance\nExample: tevm action get-balance --address 0x4200000000000000000000000000000000000006 --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	address: 'Account address to get balance for (env: TEVM_ADDRESS)',
	blockNumber: 'Block number to query at (env: TEVM_BLOCK_NUMBER)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])
export const options = z.object({
	address: strOpt(optionDescriptions.address),
	...createBlockOptions(),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

export default function GetBalance({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getBalance',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = {
				address: directInput(enhancedOptions, 'address', '0xA0Cf798816D4b9b9866b5330EEa46a18382f251e'),
			}
			const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
			if (blockNumber !== undefined) params['blockNumber'] = blockNumber
			else if (enhancedOptions['blockTag']) params['blockTag'] = enhancedOptions['blockTag']
			return params
		},
		executeAction: async (client, params) => client.getBalance(params),
	})

	if (actionResult.editorActive) return null
	const addr = typeof actionResult.options['address'] === 'string' ? actionResult.options['address'] : undefined
	const shortAddr = addr ? `${addr.substring(0, 6)}...${addr.substring(38)}` : '0xA0Cf...251e'
	return (
		<CliAction {...actionResult} targetName={`address ${shortAddr}`} successMessage="Balance retrieved successfully!" />
	)
}
