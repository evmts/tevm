import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt, parseStorageWord } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Read a raw contract storage slot\nExample: tevm get-storage-at --address 0x4200000000000000000000000000000000000006 --slot 0x0 --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	address: 'Contract address to get storage from (env: TEVM_ADDRESS)',
	slot: 'Storage slot to read (env: TEVM_SLOT)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	blockNumber: 'Block number to get storage at (env: TEVM_BLOCK_NUMBER)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	address: strOpt(optionDescriptions.address),
	slot: strOpt(optionDescriptions.slot),
	...createBlockOptions(),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

export default function GetStorageAt({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getStorageAt',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = {
				address: directInput(enhancedOptions, 'address', '0x0000000000000000000000000000000000000000'),
				slot: parseStorageWord(String(directInput(enhancedOptions, 'slot', '0x0')), 'Storage slot'),
			}
			const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
			if (blockNumber !== undefined) params['blockNumber'] = blockNumber
			else if (enhancedOptions['blockTag']) params['blockTag'] = enhancedOptions['blockTag']
			return params
		},
		executeAction: async (client, params) => client.getStorageAt(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`storage slot ${String(actionResult.options['slot'] || '0x0')} at ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Storage value retrieved successfully!"
		/>
	)
}
