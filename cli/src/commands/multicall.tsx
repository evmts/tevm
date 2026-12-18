import { useMemo } from 'react'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { FALLBACK_ERC20_ABI, loadCliJsonArray, parseOptionalBigInt } from '../utils/cli-parsers.js'
import { boolOpt, createBlockOptions, createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Read several contracts in one request\nExample: tevm multicall --contracts ./calls.json --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	contracts: 'Array of contract calls in JSON format or file path (env: TEVM_CONTRACTS)',
	multicallAddress: 'Address of the multicall contract (env: TEVM_MULTICALL_ADDRESS)',
	allowFailure: 'Whether to allow calls to fail (env: TEVM_ALLOW_FAILURE)',
	blockTag: 'Block tag (latest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	blockNumber: 'Block number to execute at (env: TEVM_BLOCK_NUMBER)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	contracts: strOpt(optionDescriptions.contracts),
	multicallAddress: strOpt(optionDescriptions.multicallAddress),
	allowFailure: boolOpt(optionDescriptions.allowFailure, 'allow_failure', false),
	...createBlockOptions(),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	contracts: '[]',
	allowFailure: false,
	blockTag: 'latest',
	rpc: 'http://localhost:8545',
}

/** Build validated `multicall` parameters from CLI options. */
export function buildMulticallParams(enhancedOptions: CliActionOptions): Record<string, unknown> {
	const contractsInput = enhancedOptions['contracts'] ?? defaultValues['contracts']
	const contracts = loadCliJsonArray(contractsInput, 'Contracts').map((contract) =>
		contract['abi'] ? contract : { ...contract, abi: FALLBACK_ERC20_ABI },
	)
	const params: Record<string, unknown> = { contracts }
	if (enhancedOptions['multicallAddress']) params['multicallAddress'] = enhancedOptions['multicallAddress']
	if (enhancedOptions['allowFailure'] !== undefined) params['allowFailure'] = enhancedOptions['allowFailure']

	const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
	if (blockNumber !== undefined) {
		params['blockNumber'] = blockNumber
	} else if (enhancedOptions['blockTag']) {
		params['blockTag'] = enhancedOptions['blockTag']
	}
	return params
}

export default function Multicall({ options }: Props) {
	const actionResult = useAction({
		actionName: 'multicall',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildMulticallParams,
		executeAction: async (client, params) => client.multicall({ ...params, deployless: !params['multicallAddress'] }),
	})

	const contractCount = useMemo(() => {
		try {
			return loadCliJsonArray(actionResult.options['contracts'], 'Contracts').length
		} catch {
			return 0
		}
	}, [actionResult.options['contracts']])

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`${contractCount} contract calls`}
			successMessage="Multicall executed successfully!"
		/>
	)
}
