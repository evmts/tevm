import { writeFileSync } from 'node:fs'
import type { Hex } from 'viem'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { createCommonOptions, strOpt } from '../utils/options.js'

type DumpStateParams = { outputFile?: string }
type DumpStateResult = Hex

export const description =
	'Dump local EVM state to JSON\nExample: tevm dump-state --rpc https://mainnet.optimism.io --run --output-file state.json'

const optionDescriptions = {
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockTag: 'Block tag to dump state from (latest, earliest, pending, etc.) (env: TEVM_BLOCK_TAG)',
	outputFile: 'Optional file path to save the state to (env: TEVM_OUTPUT_FILE)',
}

export const args = z.tuple([])

export const options = z.object({
	blockTag: strOpt(optionDescriptions.blockTag),
	outputFile: strOpt(optionDescriptions.outputFile),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
	blockTag: 'latest',
}

export default function DumpState({ options }: Props) {
	const actionResult = useAction<DumpStateParams, DumpStateResult>({
		actionName: 'dump-state',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions): DumpStateParams => {
			if (enhancedOptions['blockTag'] && enhancedOptions['blockTag'] !== 'latest') {
				throw new Error('Only current native state can be dumped')
			}
			const outputFile =
				typeof enhancedOptions['outputFile'] === 'string' && enhancedOptions['outputFile'].length > 0
					? enhancedOptions['outputFile']
					: undefined
			return outputFile ? { outputFile } : {}
		},
		executeAction: async (client, params): Promise<DumpStateResult> => {
			const result = await client.tevmDumpState()
			if (params.outputFile) {
				try {
					writeFileSync(params.outputFile, `${JSON.stringify(result)}\n`)
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error)
					throw new Error(`Failed to write state to file ${params.outputFile}: ${message}`)
				}
			}
			return result
		},
	})

	return <CliAction {...actionResult} targetName="dump state" successMessage="State dumped successfully!" />
}
