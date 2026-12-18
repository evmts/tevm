import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt } from '../utils/cli-parsers.js'
import { boolOpt, createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Get a block by number, hash, or tag\nExample: tevm get-block --block-tag latest --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	blockHash: 'Block hash to get information for (env: TEVM_BLOCK_HASH)',
	blockNumber: 'Block number to get information for (env: TEVM_BLOCK_NUMBER)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	includeTransactions: 'Whether to include full transaction objects (env: TEVM_INCLUDE_TRANSACTIONS)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	blockHash: strOpt(optionDescriptions.blockHash),
	...createBlockOptions(),
	includeTransactions: boolOpt(optionDescriptions.includeTransactions, 'include_transactions', false),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	includeTransactions: false,
	rpc: 'http://localhost:8545',
}

export default function GetBlock({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getBlock',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = {}
			if (enhancedOptions['blockHash']) {
				params['blockHash'] = enhancedOptions['blockHash']
			} else {
				const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
				if (blockNumber !== undefined) params['blockNumber'] = blockNumber
				else if (enhancedOptions['blockTag']) params['blockTag'] = enhancedOptions['blockTag']
			}
			if (enhancedOptions['includeTransactions'] !== undefined) {
				params['includeTransactions'] = enhancedOptions['includeTransactions']
			}
			return params
		},
		executeAction: async (client, params) => client.getBlock(params),
	})

	if (actionResult.editorActive) return null
	const blockHash =
		typeof actionResult.options['blockHash'] === 'string' ? actionResult.options['blockHash'] : undefined
	const targetDesc = blockHash
		? `block ${blockHash.substring(0, 10)}...`
		: actionResult.options['blockNumber']
			? `block #${String(actionResult.options['blockNumber'])}`
			: actionResult.options['blockTag'] && actionResult.options['blockTag'] !== 'latest'
				? `${String(actionResult.options['blockTag'])} block`
				: 'latest block'

	return (
		<CliAction {...actionResult} targetName={targetDesc} successMessage="Block information retrieved successfully!" />
	)
}
