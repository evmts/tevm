import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { createCommonOptions } from '../utils/options.js'

export const description =
	'Get the current gas price\nExample: tevm get-gas-price --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = { rpc: 'RPC endpoint (env: TEVM_RPC)' }

export const args = z.tuple([])
export const options = z.object(createCommonOptions())

type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

const defaultValues: CliActionOptions = { rpc: 'http://localhost:8545' }

export default function GetGasPrice({ options }: Props) {
	const actionResult = useAction({
		actionName: 'getGasPrice',
		options,
		defaultValues,
		optionDescriptions,
		createParams: () => ({}),
		executeAction: async (client) => client.getGasPrice(),
	})

	if (actionResult.editorActive) return null
	return (
		<CliAction {...actionResult} targetName="current gas price" successMessage="Gas price retrieved successfully!" />
	)
}
