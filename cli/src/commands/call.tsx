import { toHex } from 'viem'
import { z } from 'zod'
import CliAction from '../components/CliAction.js'
import { envVar, useAction } from '../hooks/useAction.js'
import { nativeCallOptionDescriptions, nativeCallOptions } from '../utils/native-call-options.js'
import { nativeCallParams } from '../utils/native-call-params.js'
import { boolOpt, strOpt } from '../utils/options.js'

export const description = 'Simulate or submit a native EVM call; --trace returns a call tree or opcode steps'
export const args = z.tuple([])

const optionDescriptions = {
	...nativeCallOptionDescriptions,
	abi: 'Contract ABI as JSON string or file path for decoding traces (env: TEVM_ABI)',
	trace: 'Return a trace for the simulated call (env: TEVM_TRACE)',
	tracer: 'Tracer to use with --trace: callTracer or opcode (env: TEVM_TRACER)',
}

export const options = z.object({
	...nativeCallOptions(),
	abi: strOpt(optionDescriptions.abi),
	trace: boolOpt(optionDescriptions.trace, 'trace', false),
	tracer: strOpt(optionDescriptions.tracer, 'callTracer'),
})
type Props = { args: z.infer<typeof args>; options: z.infer<typeof options> }

export default function Call({ options }: Props) {
	const result = useAction({
		actionName: 'call',
		options,
		defaultValues: { trace: false, tracer: 'callTracer' },
		optionDescriptions,
		createParams: nativeCallParams,
		executeAction: async (client, params) => {
			if (!options.trace) return client.tevmCall(params)
			if (params.addToBlockchain || params.addToMempool) {
				throw new Error('Trace a simulation before submitting it')
			}
			const tx = Object.fromEntries(
				Object.entries(params)
					.filter(([key]) => key !== 'blockTag')
					.map(([key, value]) => [key, typeof value === 'bigint' ? toHex(value) : value]),
			)
			const tracerName = options.tracer || envVar('tracer') || 'callTracer'
			const tracer = tracerName === 'opcode' ? undefined : { tracer: tracerName }
			return client.transport.tevm.request({
				method: 'debug_traceCall',
				params: tracer ? [tx, params.blockTag ?? 'latest', tracer] : [tx, params.blockTag ?? 'latest'],
			})
		},
	})
	return <CliAction {...result} targetName="native call" successMessage="Call completed" />
}
