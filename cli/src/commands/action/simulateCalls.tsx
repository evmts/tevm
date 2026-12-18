import { z } from 'zod'
import CliAction from '../../components/CliAction.js'
import { useAction } from '../../hooks/useAction.js'
import type { CliActionOptions } from '../../utils/action-types.js'
import { FALLBACK_ERC20_ABI, loadCliJsonArray, parseOptionalBigInt } from '../../utils/cli-parsers.js'
import { boolOpt, createBlockOptions, createCommonOptions, strOpt } from '../../utils/options.js'

export const description =
	'Simulate a bundle of calls without committing state\nExample: tevm action simulate-calls --calls ./calls.json --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	account: 'Account to simulate calls from (env: TEVM_ACCOUNT)',
	blockNumber: 'Block number to simulate at (env: TEVM_BLOCK_NUMBER)',
	blockTag: 'Block tag (latest, pending, etc.) to simulate at (env: TEVM_BLOCK_TAG)',
	calls: 'Calls as inline JSON or a JSON file path (env: TEVM_CALLS)',
	traceAssetChanges: 'Whether to trace asset changes (env: TEVM_TRACE_ASSET_CHANGES)',
	traceTransfers: 'Whether to trace transfers (env: TEVM_TRACE_TRANSFERS)',
	validation: 'Whether to enable validation mode (env: TEVM_VALIDATION)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

export const args = z.tuple([])

export const options = z.object({
	account: strOpt(optionDescriptions.account),
	...createBlockOptions(),
	calls: strOpt(optionDescriptions.calls),
	traceAssetChanges: boolOpt(optionDescriptions.traceAssetChanges, 'trace_asset_changes', true),
	traceTransfers: boolOpt(optionDescriptions.traceTransfers, 'trace_transfers', false),
	validation: boolOpt(optionDescriptions.validation, 'validation', false),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const DEFAULT_CALLS: Record<string, unknown>[] = [
	{ to: '0xcb98643b8786950F0461f3B0edf99D88F274574D', value: '1000000000000000000' },
	{ to: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8', data: '0xdeadbeef' },
]

const defaultValues: CliActionOptions = {
	account: '0x5a0b54d5dc17e482fe8b0bdca5320161b95fb929',
	blockTag: 'latest',
	calls: DEFAULT_CALLS,
	traceAssetChanges: true,
	traceTransfers: false,
	validation: false,
	rpc: 'http://localhost:8545',
}

/** Build validated `simulateCalls` parameters from CLI options. */
export function buildSimulateCallsParams(enhancedOptions: CliActionOptions): Record<string, unknown> {
	const params: Record<string, unknown> = {}
	if (enhancedOptions['account']) params['account'] = enhancedOptions['account']

	const blockNumber = parseOptionalBigInt(enhancedOptions['blockNumber'], 'blockNumber')
	if (blockNumber !== undefined) {
		params['blockNumber'] = blockNumber
	} else if (enhancedOptions['blockTag']) {
		params['blockTag'] = enhancedOptions['blockTag']
	}

	const rawCalls = enhancedOptions['calls'] ? loadCliJsonArray(enhancedOptions['calls'], 'Calls') : DEFAULT_CALLS
	params['calls'] = rawCalls.map((call, idx) => {
		const next: Record<string, unknown> =
			call['functionName'] && !call['abi'] ? { ...call, abi: FALLBACK_ERC20_ABI } : { ...call }
		if (next['value'] !== undefined) {
			next['value'] = parseOptionalBigInt(next['value'], `calls[${idx}].value`)
		}
		return next
	})

	if (enhancedOptions['traceAssetChanges'] !== undefined) {
		params['traceAssetChanges'] = enhancedOptions['traceAssetChanges']
	}
	if (enhancedOptions['traceTransfers'] !== undefined) {
		params['traceTransfers'] = enhancedOptions['traceTransfers']
	}
	if (enhancedOptions['validation'] !== undefined) {
		params['validation'] = enhancedOptions['validation']
	}
	return params
}

export default function SimulateCalls({ options }: Props) {
	const actionResult = useAction({
		actionName: 'simulateCalls',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildSimulateCallsParams,
		executeAction: async (client, params) => {
			if (!client.simulateCalls) {
				throw new Error(
					'simulateCalls action is not available on this client. Make sure you are using a compatible client.',
				)
			}
			return client.simulateCalls(params)
		},
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction
			{...actionResult}
			targetName={`${Array.isArray(actionResult.options['calls']) ? actionResult.options['calls'].length : 0} calls`}
			successMessage="Calls simulated successfully!"
		/>
	)
}
