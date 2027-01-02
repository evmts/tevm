import { z } from 'zod'
import CliAction from '../../components/CliAction.js'
import { useAction } from '../../hooks/useAction.js'
import type { CliActionOptions } from '../../utils/action-types.js'
import { parseOptionalBigInt } from '../../utils/cli-parsers.js'
import { directInput, optionalInput } from '../../utils/direct-input.js'
import { createBlockOptions, createCommonOptions, strOpt } from '../../utils/options.js'

export const description =
	'Create an EIP-2930 access list\nExample: tevm action create-access-list --to 0x4200000000000000000000000000000000000006 --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	account: 'Account (address) to create an access list for (env: TEVM_ACCOUNT)',
	blockNumber: 'Block number to create an access list for (env: TEVM_BLOCK_NUMBER)',
	blockTag: 'Block tag to create an access list for (env: TEVM_BLOCK_TAG)',
	data: 'Contract function selector with encoded arguments (env: TEVM_DATA)',
	gasPrice: 'Price (in wei) to pay per gas (for Legacy Transactions) (env: TEVM_GAS_PRICE)',
	maxFeePerGas: 'Max fee per gas in wei (for EIP-1559 Transactions) (env: TEVM_MAX_FEE_PER_GAS)',
	maxPriorityFeePerGas:
		'Max priority fee per gas in wei (for EIP-1559 Transactions) (env: TEVM_MAX_PRIORITY_FEE_PER_GAS)',
	to: 'Transaction recipient address (env: TEVM_TO)',
	value: 'Value (in wei) sent with this transaction (env: TEVM_VALUE)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	account: strOpt(optionDescriptions.account),
	...createBlockOptions(),
	data: strOpt(optionDescriptions.data),
	gasPrice: strOpt(optionDescriptions.gasPrice),
	maxFeePerGas: strOpt(optionDescriptions.maxFeePerGas),
	maxPriorityFeePerGas: strOpt(optionDescriptions.maxPriorityFeePerGas),
	to: strOpt(optionDescriptions.to),
	value: strOpt(optionDescriptions.value),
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

/** Build validated `createAccessList` parameters from CLI options. */
export function buildCreateAccessListParams(enhancedOptions: CliActionOptions): Record<string, unknown> {
	const params: Record<string, unknown> = {}
	const account = optionalInput(enhancedOptions, 'account', '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266')
	if (account) params['account'] = account

	const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
	if (blockNumber !== undefined) {
		params['blockNumber'] = blockNumber
	} else if (enhancedOptions['blockTag']) {
		params['blockTag'] = enhancedOptions['blockTag']
	}

	const data = optionalInput(enhancedOptions, 'data', '0xdeadbeef')
	if (data) params['data'] = data

	const gasPrice = parseOptionalBigInt(enhancedOptions['gasPrice'], 'gasPrice')
	if (gasPrice !== undefined) {
		params['gasPrice'] = gasPrice
	} else {
		const maxFeePerGas = parseOptionalBigInt(enhancedOptions['maxFeePerGas'], 'maxFeePerGas')
		const maxPriorityFeePerGas = parseOptionalBigInt(enhancedOptions['maxPriorityFeePerGas'], 'maxPriorityFeePerGas')
		if (maxFeePerGas !== undefined) params['maxFeePerGas'] = maxFeePerGas
		if (maxPriorityFeePerGas !== undefined) params['maxPriorityFeePerGas'] = maxPriorityFeePerGas
	}

	params['to'] = directInput(enhancedOptions, 'to', '0x70997970c51812dc3a010c7d01b50e0d17dc79c8')
	const value = parseOptionalBigInt(enhancedOptions['value'], 'value')
	if (value !== undefined) params['value'] = value
	return params
}

export default function CreateAccessList({ options }: Props) {
	const actionResult = useAction({
		actionName: 'createAccessList',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildCreateAccessListParams,
		executeAction: async (client, params) => client.createAccessList(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`transaction to ${String(actionResult.options['to'] || '0x7099...c8')}`}
			successMessage="Access list created successfully!"
		/>
	)
}
