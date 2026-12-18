import type { GetAccountParams, GetAccountResult } from '@tevm/actions'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { boolOpt, createCommonOptions, reqStrOpt, strOpt } from '../utils/options.js'

export const description =
	'Get local account balance, nonce, code, and storage metadata\nExample: tevm get-account --address 0x4200000000000000000000000000000000000006 --rpc https://mainnet.optimism.io --run --json'

const optionDescriptions = {
	address: 'Ethereum address of the account to get (env: TEVM_ADDRESS)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	returnStorage: 'Return account storage (can be expensive) (env: TEVM_RETURN_STORAGE)',
	blockTag: 'Block tag to fetch account from (latest, earliest, pending, etc.) (env: TEVM_BLOCK_TAG)',
}

export const args = z.tuple([])

export const options = z.object({
	address: reqStrOpt(optionDescriptions.address),
	returnStorage: boolOpt(optionDescriptions.returnStorage, 'return_storage', false),
	blockTag: strOpt(optionDescriptions.blockTag),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
	returnStorage: false,
	blockTag: 'latest',
}

export default function GetAccount({ options }: Props) {
	const actionResult = useAction<GetAccountParams, GetAccountResult>({
		actionName: 'get-account',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions): GetAccountParams => {
			const targetAddress = enhancedOptions['address']
			if (typeof targetAddress !== 'string' || targetAddress.length === 0) {
				throw new Error('Address is required')
			}
			if (enhancedOptions['blockTag'] && enhancedOptions['blockTag'] !== 'latest') {
				throw new Error('Use get-balance/get-storage-at for historical reads')
			}
			return {
				address: targetAddress as `0x${string}`,
				...(enhancedOptions['returnStorage'] === true ? { returnStorage: true } : {}),
			}
		},
		executeAction: async (client, params) => (await client.tevmGetAccount(params)) as unknown as GetAccountResult,
	})

	return (
		<CliAction
			{...actionResult}
			targetName={`account ${String(actionResult.options['address'] ?? '')}`}
			successMessage="Account retrieved successfully!"
		/>
	)
}
