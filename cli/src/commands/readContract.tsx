import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions, ReadContractParams } from '../utils/action-types.js'
import { FALLBACK_ERC20_ABI, loadCliAbi, parseCliJsonArgs } from '../utils/cli-parsers.js'
import { createCommonOptions, reqStrOpt, strOpt } from '../utils/options.js'

export const description =
	'Read a decoded contract function\nExample: tevm read-contract --address 0x4200000000000000000000000000000000000006 --abi ./erc20.json --function-name name --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	address: 'Contract address (env: TEVM_ADDRESS)',
	abi: 'Contract ABI as JSON string or file path (env: TEVM_ABI)',
	functionName: 'Function name to call (env: TEVM_FUNCTION_NAME)',
	args: 'Function arguments as JSON array (env: TEVM_ARGS)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockTag: 'Block tag (latest, pending, etc.) or number (env: TEVM_BLOCK_TAG)',
}

export const args = z.tuple([])

export const options = z.object({
	address: reqStrOpt(optionDescriptions.address),
	abi: reqStrOpt(optionDescriptions.abi),
	functionName: reqStrOpt(optionDescriptions.functionName),
	args: strOpt(optionDescriptions.args),
	blockTag: strOpt(optionDescriptions.blockTag),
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

export default function ReadContract({ options }: Props) {
	const actionResult = useAction<ReadContractParams, unknown>({
		actionName: 'readContract',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions): ReadContractParams => {
			const abi = loadCliAbi(enhancedOptions['abi'], FALLBACK_ERC20_ABI)
			const parsedArgs = parseCliJsonArgs(enhancedOptions['args'], 'args')
			return {
				address: String(enhancedOptions['address'] ?? ''),
				abi,
				functionName: String(enhancedOptions['functionName'] ?? ''),
				args: parsedArgs,
				...(typeof enhancedOptions['blockTag'] === 'string' ? { blockTag: enhancedOptions['blockTag'] } : {}),
			}
		},
		executeAction: async (client, params) => client.readContract(params),
	})

	return (
		<CliAction
			{...actionResult}
			targetName={`${String(actionResult.options['functionName'] ?? '')} at ${String(actionResult.options['address'] ?? '')}`}
			successMessage="Contract read successfully!"
		/>
	)
}
