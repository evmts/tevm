import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { DEFAULT_TRANSFER_EVENT_ABI, loadCliAbi, parseBlockIdentifier, parseCliJsonArgs } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Create a filter for decoded contract events\nExample: tevm create-contract-event-filter --address 0x4200000000000000000000000000000000000006 --abi ./erc20.json --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	abi: 'Contract ABI as JSON string or file path (env: TEVM_ABI)',
	address: 'Contract address to filter events from (env: TEVM_ADDRESS)',
	eventName: 'Name of the event to filter (env: TEVM_EVENT_NAME)',
	args: 'Event arguments as JSON array (env: TEVM_ARGS)',
	fromBlock: 'Starting block for filtering (env: TEVM_FROM_BLOCK)',
	toBlock: 'Ending block for filtering (env: TEVM_TO_BLOCK)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	abi: strOpt(optionDescriptions.abi),
	address: strOpt(optionDescriptions.address),
	eventName: strOpt(optionDescriptions.eventName),
	args: strOpt(optionDescriptions.args),
	fromBlock: strOpt(optionDescriptions.fromBlock),
	toBlock: strOpt(optionDescriptions.toBlock),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	eventName: 'Transfer',
	fromBlock: 'latest',
	toBlock: 'latest',
	rpc: 'http://localhost:8545',
}

/** Build validated `createContractEventFilter` parameters (failing fast on malformed ABI/args/block). */
export function buildContractEventFilterParams(enhancedOptions: CliActionOptions): Record<string, unknown> {
	const params: Record<string, unknown> = {
		abi: loadCliAbi(enhancedOptions['abi'], [DEFAULT_TRANSFER_EVENT_ABI]),
	}
	// An explicit empty address matches logs from every contract.
	if (enhancedOptions['address'] !== '') {
		params['address'] = directInput(enhancedOptions, 'address', '0x0000000000000000000000000000000000000000')
	}
	if (typeof enhancedOptions['eventName'] === 'string' && enhancedOptions['eventName'].length > 0) {
		params['eventName'] = enhancedOptions['eventName']
	}
	if (typeof enhancedOptions['args'] === 'string' && enhancedOptions['args'].trim().length > 0) {
		params['args'] = parseCliJsonArgs(enhancedOptions['args'], 'args')
	}
	const fromBlock = parseBlockIdentifier(enhancedOptions['fromBlock'])
	if (fromBlock !== undefined) params['fromBlock'] = fromBlock
	const toBlock = parseBlockIdentifier(enhancedOptions['toBlock'])
	if (toBlock !== undefined) params['toBlock'] = toBlock
	return params
}

export default function CreateContractEventFilter({ options }: Props) {
	const actionResult = useAction({
		actionName: 'createContractEventFilter',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildContractEventFilterParams,
		executeAction: async (client, params) => client.createContractEventFilter(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`${String(actionResult.options['eventName'] || 'all')} events on ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Contract event filter created successfully!"
		/>
	)
}
