import { argument, option } from 'pastel'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { useAction } from '../hooks/useAction.js'
import type { CliActionOptions } from '../utils/action-types.js'
import { parseCliJsonArgs } from '../utils/cli-parsers.js'
import { compileSoliditySource } from '../utils/compile-solidity.js'
import { reqStrOpt, strOpt } from '../utils/options.js'

export const description =
	'Compile a Solidity file, deploy it locally, and call one function\nExample: tevm sol Counter.sol --function number --json'

export const args = z.tuple([
	z.string().describe(
		argument({
			name: 'source',
			description: 'Path to one Solidity source file',
		}),
	),
])

const optionDescriptions = {
	contract: 'Contract name when the source defines more than one contract (env: TEVM_CONTRACT)',
	function: 'Function to call after deployment (env: TEVM_FUNCTION)',
	args: 'Function arguments as a JSON array (env: TEVM_ARGS)',
	constructorArgs: 'Constructor arguments as a JSON array (env: TEVM_CONSTRUCTOR_ARGS)',
	from: 'Impersonated caller and deployer (env: TEVM_FROM)',
}

export const options = z.object({
	function: reqStrOpt(optionDescriptions.function),
	contract: strOpt(optionDescriptions.contract),
	args: strOpt(optionDescriptions.args, '[]'),
	constructorArgs: strOpt(optionDescriptions.constructorArgs, '[]'),
	from: strOpt(optionDescriptions.from, '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'),
	run: z
		.boolean()
		.default(true)
		.describe(option({ description: 'Run directly' })),
	local: z
		.boolean()
		.default(true)
		.describe(option({ description: 'Use an isolated native node' })),
})

type Props = {
	args: z.infer<typeof args>
	options: z.infer<typeof options>
}

type SolParams = {
	source: string
	contract?: string
	functionName: string
	args: unknown[]
	constructorArgs: unknown[]
	from: `0x${string}`
}

type SolResult = {
	contract: string
	address: `0x${string}`
	data: unknown
	executionGasUsed: bigint
}

const defaultValues: CliActionOptions = {
	args: '[]',
	constructorArgs: '[]',
	from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
}

/** Compile a Solidity file with the project's compiler, deploy the contract, and call a function. */
export default function Sol({ args: [source], options }: Props) {
	const actionResult = useAction<SolParams, SolResult>({
		actionName: 'sol',
		options,
		defaultValues,
		optionDescriptions,
		createParams: (enhancedOptions: CliActionOptions): SolParams => ({
			source,
			...(typeof enhancedOptions['contract'] === 'string' && enhancedOptions['contract'].length > 0
				? { contract: enhancedOptions['contract'] }
				: {}),
			functionName: String(enhancedOptions['function'] ?? options.function),
			args: parseCliJsonArgs(enhancedOptions['args'], 'args'),
			constructorArgs: parseCliJsonArgs(enhancedOptions['constructorArgs'], 'constructorArgs'),
			from: String(enhancedOptions['from'] || defaultValues['from']) as `0x${string}`,
		}),
		executeAction: async (client, params: SolParams): Promise<SolResult> => {
			const { contractName, abi, bytecode } = compileSoliditySource(process.cwd(), params.source, params.contract)
			const deployment = await client.tevmDeploy({
				abi,
				bytecode,
				args: params.constructorArgs,
				from: params.from,
				skipBalance: true,
			})
			if (!deployment.createdAddress) {
				throw new Error('Deployment did not return a contract address')
			}
			await client.tevmMine({ blocks: 1 })
			const call = await client.tevmContract({
				abi,
				functionName: params.functionName,
				args: params.args,
				to: deployment.createdAddress,
				from: params.from,
				skipBalance: true,
			})
			if (call.errors?.length) {
				throw new Error(call.errors.map((error: Error) => error.message).join('\n'))
			}
			return {
				contract: contractName,
				address: deployment.createdAddress,
				data: call.data,
				executionGasUsed: call.executionGasUsed ?? 0n,
			}
		},
	})

	if (actionResult.editorActive) return null
	return <CliAction {...actionResult} targetName={source} />
}
