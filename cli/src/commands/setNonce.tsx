import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseNonNegativeSafeInt } from '../utils/cli-parsers.js'
import { createCommonOptions, numOpt, strOpt } from '../utils/options.js'

export const description =
	'Set an account nonce in local state\nExample: tevm set-nonce --address 0x0000000000000000000000000000000000000001 --nonce 7 --session demo --run'

const optionDescriptions = {
	address: 'Account address to set nonce for (env: TEVM_ADDRESS)',
	nonce: 'Nonce value to set (env: TEVM_NONCE)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	address: strOpt(optionDescriptions.address),
	nonce: numOpt(optionDescriptions.nonce),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
}

export default function SetNonce({ options }: Props) {
	const actionResult = useAction({
		actionName: 'setNonce',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions) => {
			const address = enhancedOptions['address']
			if (typeof address !== 'string' || !address.trim()) throw new Error('Address is required (--address)')
			const nonce = enhancedOptions['nonce']
			if (nonce === undefined || nonce === '') throw new Error('Nonce is required (--nonce)')
			return { address, nonce: parseNonNegativeSafeInt(nonce, 'nonce') }
		},
		executeAction: async (client, params) => {
			if (!client.setNonce) {
				throw new Error(
					'setNonce action is not available on this client. Make sure you are using an Anvil or TEVM client.',
				)
			}
			return client.setNonce(params)
		},
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`account ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Account nonce set successfully!"
		/>
	)
}
