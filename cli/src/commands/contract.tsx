import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import { parseCliJsonArgs } from '../utils/cli-parsers.js'
import { nativeCallOptionDescriptions, nativeCallOptions } from '../utils/native-call-options.js'
import { nativeCallParams } from '../utils/native-call-params.js'
import { reqStrOpt, strOpt } from '../utils/options.js'
import { parseCliAbi } from '../utils/parse-cli-abi.js'

const optionDescriptions = {
	...nativeCallOptionDescriptions,
	abi: 'Contract ABI as JSON string or file path (env: TEVM_ABI)',
	functionName: 'Function name to call (env: TEVM_FUNCTION_NAME)',
	args: 'Function arguments as JSON array (env: TEVM_ARGS)',
}

export const description = 'Call an ABI contract function through native ZEVM'
export const args = z.tuple([])
export const options = z.object({
	...nativeCallOptions(),
	abi: reqStrOpt(optionDescriptions.abi),
	functionName: reqStrOpt(optionDescriptions.functionName),
	args: strOpt(optionDescriptions.args),
})
type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

export default function Contract({ options }: Props) {
	const result = useAction({
		actionName: 'contract',
		options,
		defaultValues: {},
		optionDescriptions,
		createParams: (input) => ({
			...nativeCallParams(input),
			abi: parseCliAbi(typeof input['abi'] === 'string' ? input['abi'] : undefined),
			functionName: input['functionName'],
			args: parseCliJsonArgs(input['args'], 'args'),
		}),
		executeAction: (client, params) => client.tevmContract(params),
	})
	return <CliAction {...result} targetName="contract function" successMessage="Contract call completed" />
}
