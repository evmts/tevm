import type { CallParams } from '@tevm/actions'
import type { CliActionOptions } from './action-types.js'
import { parseOptionalBigInt } from './cli-parsers.js'

const BIGINT_KEYS = ['value', 'gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'nonce'] as const

/** Convert CLI quantities to the native action contract with strict numeric validation. */
export function nativeCallParams(options: CliActionOptions): CallParams {
	const params: Record<string, unknown> = {}
	if (typeof options['to'] === 'string' && options['to'].length > 0) params['to'] = options['to']
	if (typeof options['from'] === 'string' && options['from'].length > 0) params['from'] = options['from']
	if (typeof options['data'] === 'string' && options['data'].length > 0) params['data'] = options['data']
	if (typeof options['blockTag'] === 'string' && options['blockTag'].length > 0)
		params['blockTag'] = options['blockTag']

	for (const key of BIGINT_KEYS) {
		const parsed = parseOptionalBigInt(options[key], key)
		if (parsed !== undefined) {
			params[key] = parsed
		}
	}

	if (options['submit'] === true) params['addToBlockchain'] = true
	if (options['queue'] === true) params['addToMempool'] = true
	return params as CallParams
}
