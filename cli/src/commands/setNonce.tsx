import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseNonNegativeSafeInt } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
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

/** Build `setNonce` parameters. Direct runs must supply both inputs. */
export function buildSetNonceParams(enhancedOptions: CliActionOptions) {
	return {
		address: directInput(enhancedOptions, 'address', '0x0000000000000000000000000000000000000000'),
		nonce: parseNonNegativeSafeInt(directInput(enhancedOptions, 'nonce', 1), 'nonce'),
	}
}

export default function SetNonce({ options }: Props) {
	const actionResult = useAction({
		actionName: 'setNonce',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildSetNonceParams,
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
