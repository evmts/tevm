import type { MineParams } from '@tevm/actions'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseNonNegativeSafeInt } from '../utils/cli-parsers.js'
import { createCommonOptions, numOpt } from '../utils/options.js'

export const description =
	'Mine blocks in the local EVM\nExample: tevm mine --block-count 1 --rpc https://mainnet.optimism.io --session demo --run --json'

const optionDescriptions = {
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	blockCount: 'Number of blocks to mine (env: TEVM_BLOCK_COUNT)',
	interval: 'Interval between block timestamps in seconds (env: TEVM_INTERVAL)',
}

export const args = z.tuple([])

export const options = z.object({
	blockCount: numOpt(optionDescriptions.blockCount),
	interval: numOpt(optionDescriptions.interval),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
	blockCount: 1,
	interval: 1,
}

/** Build validated `MineParams` with strict non-negative safe-integer coercion. */
export function buildMineParams(enhancedOptions: CliActionOptions): MineParams {
	return {
		blocks: parseNonNegativeSafeInt(enhancedOptions['blockCount'] ?? 1, 'blockCount'),
		interval: parseNonNegativeSafeInt(enhancedOptions['interval'] ?? 1, 'interval'),
	}
}

export default function Mine({ options }: Props) {
	const actionResult = useAction<MineParams, unknown>({
		actionName: 'mine',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildMineParams,
		executeAction: async (client, params) => client.tevmMine(params),
	})

	return (
		<CliAction
			{...actionResult}
			targetName={`mine ${String(actionResult.options['blockCount'] ?? 1)} block(s)`}
			successMessage="Mining completed successfully!"
		/>
	)
}
