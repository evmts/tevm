import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseBlockIdentifier, parseCliJsonArgs, resolveCliEventAbi } from '../utils/cli-parsers.js'
import { directInput } from '../utils/direct-input.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

export const description =
	'Create a filter for blockchain logs\nExample: tevm create-event-filter --address 0x4200000000000000000000000000000000000006 --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	address: 'Contract address to filter events from (env: TEVM_ADDRESS)',
	abi: 'Contract ABI or event ABI as JSON string or file path (env: TEVM_ABI)',
	eventName: 'Name of the event to filter (env: TEVM_EVENT_NAME)',
	args: 'Event arguments as JSON array (env: TEVM_ARGS)',
	fromBlock: 'Starting block for filtering (env: TEVM_FROM_BLOCK)',
	toBlock: 'Ending block for filtering (env: TEVM_TO_BLOCK)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	address: strOpt(optionDescriptions.address),
	abi: strOpt(optionDescriptions.abi),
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

/** Build Viem `createEventFilter` parameters using the `{ event, address, args, fromBlock, toBlock }` contract. */
export function buildEventFilterParams(enhancedOptions: CliActionOptions): Record<string, unknown> {
	const eventName = typeof enhancedOptions['eventName'] === 'string' ? enhancedOptions['eventName'] : undefined
	const params: Record<string, unknown> = {
		event: resolveCliEventAbi(enhancedOptions['abi'], eventName),
	}
	// An explicit empty address matches logs from every contract.
	if (enhancedOptions['address'] !== '') {
		params['address'] = directInput(enhancedOptions, 'address', '0x0000000000000000000000000000000000000000')
	}
	if (typeof enhancedOptions['args'] === 'string' && enhancedOptions['args'].trim().length > 0) {
		const parsedArgs = parseCliJsonArgs(enhancedOptions['args'], 'args')
		if (parsedArgs.length > 0) {
			params['args'] = parsedArgs
		}
	}
	const fromBlock = parseBlockIdentifier(enhancedOptions['fromBlock'])
	if (fromBlock !== undefined) params['fromBlock'] = fromBlock
	const toBlock = parseBlockIdentifier(enhancedOptions['toBlock'])
	if (toBlock !== undefined) params['toBlock'] = toBlock
	return params
}

export default function CreateEventFilter({ options }: Props) {
	const actionResult = useAction({
		actionName: 'createEventFilter',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildEventFilterParams,
		executeAction: async (client, params) => client.createEventFilter(params),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`${String(actionResult.options['eventName'] || 'all')} events on ${String(actionResult.options['address'] || '0x0000...0000')}`}
			successMessage="Event filter created successfully!"
		/>
	)
}
