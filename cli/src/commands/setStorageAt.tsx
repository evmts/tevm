import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseStorageWord } from '../utils/cli-parsers.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Set a contract storage slot in local state\nExample: tevm set-storage-at --address 0x0000000000000000000000000000000000000001 --index 0x0 --value 0x01 --session demo --run'

const optionDescriptions = {
	address: 'Contract address to set storage for (env: TEVM_ADDRESS)',
	index: 'Storage slot index (env: TEVM_INDEX)',
	value: 'Value to set at the storage slot (env: TEVM_VALUE)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	address: strOpt(optionDescriptions.address),
	index: strOpt(optionDescriptions.index),
	value: strOpt(optionDescriptions.value),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
}

export default function SetStorageAt({ options }: Props) {
	const actionResult = useAction({
		actionName: 'setStorageAt',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const address = enhancedOptions['address']
			if (typeof address !== 'string' || address.length === 0) {
				throw new Error('Address is required (--address)')
			}
			const index = enhancedOptions['index']
			if (typeof index !== 'string' || index.length === 0) {
				throw new Error('Storage slot index is required (--index)')
			}
			const value = enhancedOptions['value']
			if (typeof value !== 'string' || value.length === 0) {
				throw new Error('Storage value is required (--value)')
			}
			return {
				address,
				index: parseStorageWord(index, 'Storage slot index'),
				value: parseStorageWord(value, 'Storage value'),
			}
		},
		executeAction: async (client, params) =>
			client.tevmSetAccount({
				address: params.address,
				storage: { [params.index]: params.value },
			}),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`storage slot ${String(actionResult.options['index'] || '0x0')} at ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Storage value set successfully!"
		/>
	)
}
