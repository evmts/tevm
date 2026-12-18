import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import { parseCliJsonArgs } from '../utils/cli-parsers.js'
import { nativeCallOptionDescriptions, nativeCallOptions } from '../utils/native-call-options.js'
import { nativeCallParams } from '../utils/native-call-params.js'
import { reqStrOpt, strOpt } from '../utils/options.js'
import { parseCliAbi } from '../utils/parse-cli-abi.js'

const { to: _omitTo, data: _omitData, ...deployCallOptions } = nativeCallOptions()
const { to: _omitToDesc, data: _omitDataDesc, ...deployCallDescriptions } = nativeCallOptionDescriptions

const optionDescriptions = {
	...deployCallDescriptions,
	bytecode: 'Contract creation bytecode (env: TEVM_BYTECODE)',
	abi: 'Contract ABI as JSON string or file path (env: TEVM_ABI)',
	args: 'Constructor arguments as JSON array (env: TEVM_ARGS)',
}

export const description = 'Deploy bytecode through native ZEVM; --queue defers mining on a live server'
export const args = z.tuple([])
export const options = z.object({
	...deployCallOptions,
	bytecode: reqStrOpt(optionDescriptions.bytecode),
	abi: strOpt(optionDescriptions.abi),
	args: strOpt(optionDescriptions.args),
})
type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

export default function Deploy({ options }: Props) {
	const result = useAction({
		actionName: 'deploy',
		options,
		defaultValues: {},
		optionDescriptions,
		createParams: (input) => ({
			...nativeCallParams(input),
			bytecode: input['bytecode'],
			abi: parseCliAbi(typeof input['abi'] === 'string' ? input['abi'] : undefined),
			args: parseCliJsonArgs(input['args'], 'args'),
		}),
		executeAction: (client, params) => client.tevmDeploy(params),
	})
	return <CliAction {...result} targetName="deployment" successMessage="Deployment submitted" />
}
