import type { SetAccountParams } from '@tevm/actions'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseCliJsonRecord, parseOptionalBigInt } from '../utils/cli-parsers.js'
import { createCommonOptions, reqStrOpt, strOpt } from '../utils/options.js'

export const description =
	'Mutate a local account balance, nonce, code, or storage\nExample: tevm set-account --address 0x0000000000000000000000000000000000000001 --balance 1000000000000000000 --session demo --run --json'

const optionDescriptions = {
	address: 'Ethereum address of the account to set (env: TEVM_ADDRESS)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
	nonce: 'Account nonce (env: TEVM_NONCE)',
	balance: 'Account balance in wei (env: TEVM_BALANCE)',
	deployedBytecode: 'Contract bytecode to set account to (env: TEVM_DEPLOYED_BYTECODE)',
	storageRoot: 'Storage root to set account to (env: TEVM_STORAGE_ROOT)',
	state: 'Key-value mapping to override all slots in the account storage (env: TEVM_STATE)',
	stateDiff: 'Key-value mapping to override individual slots in the account storage (env: TEVM_STATE_DIFF)',
}

export const args = z.tuple([])

export const options = z.object({
	address: reqStrOpt(optionDescriptions.address),
	nonce: strOpt(optionDescriptions.nonce),
	balance: strOpt(optionDescriptions.balance),
	deployedBytecode: strOpt(optionDescriptions.deployedBytecode),
	storageRoot: strOpt(optionDescriptions.storageRoot),
	state: strOpt(optionDescriptions.state),
	stateDiff: strOpt(optionDescriptions.stateDiff),
	...createCommonOptions(),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

const defaultValues: CliActionOptions = {
	rpc: 'http://localhost:8545',
}

/** Build validated `SetAccountParams` from CLI options. */
export function buildSetAccountParams(enhancedOptions: CliActionOptions): SetAccountParams {
	const targetAddress = enhancedOptions['address']
	if (typeof targetAddress !== 'string' || targetAddress.length === 0) {
		throw new Error('Address is required')
	}
	if (enhancedOptions['storageRoot'] || enhancedOptions['state']) {
		throw new Error(
			'Use --state-diff to update explicit storage slots; storage roots and replacement state are unsupported',
		)
	}
	const nonce = parseOptionalBigInt(enhancedOptions['nonce'], 'nonce')
	const balance = parseOptionalBigInt(enhancedOptions['balance'], 'balance')
	const deployedBytecode =
		typeof enhancedOptions['deployedBytecode'] === 'string' && enhancedOptions['deployedBytecode'].length > 0
			? (enhancedOptions['deployedBytecode'] as `0x${string}`)
			: undefined
	const storage = parseCliJsonRecord(enhancedOptions['stateDiff'], 'stateDiff') as
		| Record<`0x${string}`, `0x${string}`>
		| undefined

	return {
		address: targetAddress as `0x${string}`,
		...(nonce !== undefined ? { nonce } : {}),
		...(balance !== undefined ? { balance } : {}),
		...(deployedBytecode !== undefined ? { deployedBytecode } : {}),
		...(storage !== undefined ? { storage } : {}),
	}
}

export default function SetAccount({ options }: Props) {
	const actionResult = useAction<SetAccountParams, unknown>({
		actionName: 'set-account',
		options,
		defaultValues,
		optionDescriptions,
		createParams: buildSetAccountParams,
		executeAction: async (client, params) => client.tevmSetAccount(params),
	})

	return (
		<CliAction
			{...actionResult}
			targetName={`account ${String(actionResult.options['address'] ?? '')}`}
			successMessage="Account properties set successfully!"
		/>
	)
}
