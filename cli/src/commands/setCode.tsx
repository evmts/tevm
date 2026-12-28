import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Set bytecode at an address in local state\nExample: tevm set-code --address 0x0000000000000000000000000000000000000001 --bytecode 0x00 --session demo --run'

const optionDescriptions = {
	address: 'Contract address to set bytecode for (env: TEVM_ADDRESS)',
	bytecode: 'Bytecode to set at the address (env: TEVM_BYTECODE)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])
export const options = z.object({
	address: strOpt(optionDescriptions.address),
	bytecode: strOpt(optionDescriptions.bytecode),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
}

export default function SetCode({ options }: Props) {
	const actionResult = useAction({
		actionName: 'setCode',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const address = enhancedOptions['address']
			if (typeof address !== 'string' || !address.trim()) throw new Error('Address is required (--address)')
			const bytecode = enhancedOptions['bytecode']
			if (typeof bytecode !== 'string' || !bytecode.trim()) throw new Error('Bytecode is required (--bytecode)')
			return { address, bytecode }
		},
		executeAction: async (client, params) => {
			if (!client.setCode) {
				throw new Error(
					'setCode action is not available on this client. Make sure you are using an Anvil or TEVM client.',
				)
			}
			return client.setCode(params)
		},
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`contract at ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Contract bytecode set successfully!"
		/>
	)
}
