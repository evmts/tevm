import { option } from 'pastel'
import { isAddress } from 'viem'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseOptionalBigInt } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Estimate transaction gas\nExample: tevm estimate-gas --to 0x4200000000000000000000000000000000000006 --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	to: 'Target contract address (env: TEVM_TO)',
	from: 'Address to send the transaction from (env: TEVM_FROM)',
	data: 'Transaction data (hex encoded) (env: TEVM_DATA)',
	value: 'ETH value to send in wei (env: TEVM_VALUE)',
	gas: 'Gas limit for the transaction (env: TEVM_GAS)',
	gasPrice: 'Gas price in wei (env: TEVM_GAS_PRICE)',
	maxFeePerGas: 'Maximum fee per gas (EIP-1559) (env: TEVM_MAX_FEE_PER_GAS)',
	maxPriorityFeePerGas: 'Maximum priority fee per gas (EIP-1559) (env: TEVM_MAX_PRIORITY_FEE_PER_GAS)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockTag: 'Block tag (latest, pending, etc.) or number (env: TEVM_BLOCK_TAG)',
}

const addressOpt = (desc: string) =>
	z
		.string()
		.optional()
		.refine((addr) => !addr || isAddress(addr), { message: 'Must be a valid Ethereum address' })
		.describe(option({ description: desc }))

export const args = z.tuple([])

export const options = z.object({
	to: addressOpt(optionDescriptions.to),
	from: addressOpt(optionDescriptions.from),
	data: strOpt(optionDescriptions.data),
	value: strOpt(optionDescriptions.value),
	gas: strOpt(optionDescriptions.gas),
	gasPrice: strOpt(optionDescriptions.gasPrice),
	maxFeePerGas: strOpt(optionDescriptions.maxFeePerGas),
	maxPriorityFeePerGas: strOpt(optionDescriptions.maxPriorityFeePerGas),
	blockTag: strOpt(optionDescriptions.blockTag, 'latest'),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	data: '0x',
	rpc: 'http://localhost:8545',
	blockTag: 'latest',
}

/** Build validated viem `estimateGas` parameters from CLI options. */
export function buildEstimateGasParams(enhancedOptions: CliActionOptions): Record<string, unknown> {
	const params: Record<string, unknown> = {
		to: directInput(enhancedOptions, 'to', '0x0000000000000000000000000000000000000000'),
		data: enhancedOptions['data'] || defaultValues['data'],
	}
	if (typeof enhancedOptions['from'] === 'string' && enhancedOptions['from'].length > 0) {
		params['account'] = enhancedOptions['from']
	}
	const value = parseOptionalBigInt(enhancedOptions['value'], 'value')
	if (value !== undefined) params['value'] = value

	const gas = parseOptionalBigInt(enhancedOptions['gas'], 'gas')
	if (gas !== undefined) params['gas'] = gas

	const maxFeePerGas = parseOptionalBigInt(enhancedOptions['maxFeePerGas'], 'maxFeePerGas')
	const maxPriorityFeePerGas = parseOptionalBigInt(enhancedOptions['maxPriorityFeePerGas'], 'maxPriorityFeePerGas')
	const gasPrice = parseOptionalBigInt(enhancedOptions['gasPrice'], 'gasPrice')

	if (maxFeePerGas !== undefined || maxPriorityFeePerGas !== undefined) {
		if (maxFeePerGas !== undefined) params['maxFeePerGas'] = maxFeePerGas
		if (maxPriorityFeePerGas !== undefined) params['maxPriorityFeePerGas'] = maxPriorityFeePerGas
	} else if (gasPrice !== undefined) {
		params['gasPrice'] = gasPrice
	}

	if (enhancedOptions['blockTag']) {
		params['blockTag'] = enhancedOptions['blockTag']
	}
	return params
}

export default function EstimateGas({ options }: Props) {
	const actionResult = useAction({
		actionName: 'estimateGas',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildEstimateGasParams,
		executeAction: async (client, params) => client.estimateGas(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`transaction to ${String(actionResult.options['to'] || '0x0000...0000')}`}
			successMessage="Gas estimation completed successfully!"
		/>
	)
}
