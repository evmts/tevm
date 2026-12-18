import { readFileSync } from 'node:fs'
import type { Hex } from 'viem'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

type LoadStateParams = { state: Hex }

export const description =
	'Load saved state into the local EVM\nExample: tevm load-state --state-file state.json --rpc https://mainnet.optimism.io --run'

const optionDescriptions = {
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	stateFile: 'Path to JSON file containing the TEVM state (env: TEVM_STATE_FILE)',
	stateJson: 'JSON string containing the TEVM state (env: TEVM_STATE_JSON)',
}

export const args = z.tuple([])
export const options = z.object({
	stateFile: strOpt(optionDescriptions.stateFile),
	stateJson: strOpt(optionDescriptions.stateJson),
	...createCommonOptions(),
})

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = { rpc: 'http://localhost:8545' }

function parseState(opts: CliActionOptions): Hex {
	let raw: unknown
	if (typeof opts['stateJson'] === 'string' && opts['stateJson'].length > 0) {
		try {
			raw = JSON.parse(opts['stateJson'])
		} catch {
			throw new Error('Invalid JSON in stateJson option')
		}
	} else if (typeof opts['stateFile'] === 'string' && opts['stateFile'].length > 0) {
		try {
			raw = JSON.parse(readFileSync(opts['stateFile'], 'utf8'))
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			throw new Error(`Could not read state file ${opts['stateFile']}: ${message}`)
		}
	} else {
		throw new Error('Either stateFile or stateJson is required')
	}
	if (typeof raw !== 'string' || !/^0x(?:[0-9a-fA-F]{2})*$/.test(raw)) {
		throw new Error('State must be a JSON-encoded native hex blob')
	}
	return raw as Hex
}

export default function LoadState({ options }: Props) {
	const actionResult = useAction<LoadStateParams, unknown>({
		actionName: 'load-state',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions): LoadStateParams => ({ state: parseState(enhancedOptions) }),
		executeAction: async (client, params) => client.tevmLoadState(params.state),
	})

	return <CliAction {...actionResult} targetName="load state" successMessage="State loaded successfully!" />
}
