import { z } from 'zod'
import CliAction from '../../components/CliAction.js'
import { useAction } from '../../hooks/useAction.js'
import type { CliActionOptions } from '../../utils/action-types.js'
import { directInput } from '../../utils/direct-input.js'
import { createCommonOptions, strOpt } from '../../utils/options.js'

export const description =
	'Send a signed raw transaction\nExample: tevm action send-raw-transaction --serialized-transaction "$SIGNED_TX" --rpc http://localhost:8545 --run'

const optionDescriptions = {
	serializedTransaction: 'The signed serialized transaction (env: TEVM_SERIALIZED_TRANSACTION)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])
export const options = z.object({
	serializedTransaction: strOpt(optionDescriptions.serializedTransaction),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
}

/** Build `sendRawTransaction` parameters. Direct runs must supply the signed transaction. */
export function buildSendRawTransactionParams(enhancedOptions: CliActionOptions) {
	return {
		serializedTransaction: directInput(
			enhancedOptions,
			'serializedTransaction',
			'0x02f850018203118080825208808080c080a04012522854168b27e5dc3d5839bab5e6b39e1a0ffd343901ce1622e3d64b48f1a04e00902ae0502c4728cbf12156290df99c3ed7de85b1dbfe20b5c36931733a33',
		),
	}
}

export default function SendRawTransaction({ options }: Props) {
	const actionResult = useAction({
		actionName: 'sendRawTransaction',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildSendRawTransactionParams,
		executeAction: async (client, params) => client.sendRawTransaction(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction {...actionResult} targetName="serialized transaction" successMessage="Transaction sent successfully!" />
	)
}
