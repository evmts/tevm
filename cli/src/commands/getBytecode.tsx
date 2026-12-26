import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Get deployed bytecode at an address\nExample: tevm get-bytecode --address 0x4200000000000000000000000000000000000006 --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	address: 'Contract address to get bytecode for (env: TEVM_ADDRESS)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	blockNumber: 'Block number to get bytecode at (env: TEVM_BLOCK_NUMBER)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	address: strOpt(optionDescriptions.address),
	...createBlockOptions(),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

export default function GetBytecode({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getBytecode',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const params: Record<string, unknown> = {
				address: directInput(enhancedOptions, 'address', '0x0000000000000000000000000000000000000000'),
			}
			const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
			if (blockNumber !== undefined) {
				params['blockNumber'] = blockNumber
			} else if (enhancedOptions['blockTag']) {
				params['blockTag'] = enhancedOptions['blockTag']
			}
			return params
		},
		executeAction: async (client, params) => {
			const isLatestQuery =
				params['blockNumber'] === undefined && (!params['blockTag'] || params['blockTag'] === 'latest')
			if (isLatestQuery && typeof client.tevmGetAccount === 'function') {
				const account = await client.tevmGetAccount({
					address: params['address'],
					returnStorage: false,
				})
				return account.deployedBytecode
			}
			return client.getBytecode(params)
		},
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`contract at ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Contract bytecode retrieved successfully!"
		/>
	)
}
