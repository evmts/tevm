import { boolOpt, createCommonOptions, strOpt } from './options.js'

/** CLI option descriptions for native call/deploy/contract commands. */
export const nativeCallOptionDescriptions: Record<string, string> = {
	to: 'Destination address (env: TEVM_TO)',
	from: 'Sender address; defaults to a native unlocked account for transactions (env: TEVM_FROM)',
	data: 'Hexadecimal call data (env: TEVM_DATA)',
	value: 'Value in wei (env: TEVM_VALUE)',
	gas: 'Gas limit (env: TEVM_GAS)',
	gasPrice: 'Legacy gas price in wei (env: TEVM_GAS_PRICE)',
	maxFeePerGas: 'Maximum EIP-1559 fee per gas in wei (env: TEVM_MAX_FEE_PER_GAS)',
	maxPriorityFeePerGas: 'EIP-1559 priority fee per gas in wei (env: TEVM_MAX_PRIORITY_FEE_PER_GAS)',
	nonce: 'Transaction nonce (env: TEVM_NONCE)',
	blockTag: 'Local block selector; simulations require current state (env: TEVM_BLOCK_TAG)',
	rpc: 'RPC endpoint (env: TEVM_RPC)',
}

/** CLI flags supported by native simulation and transaction submission. */
export function nativeCallOptions() {
	return {
		...createCommonOptions(),
		to: strOpt(nativeCallOptionDescriptions['to'] ?? 'Destination address'),
		from: strOpt(nativeCallOptionDescriptions['from'] ?? 'Sender address'),
		data: strOpt(nativeCallOptionDescriptions['data'] ?? 'Hexadecimal call data'),
		value: strOpt(nativeCallOptionDescriptions['value'] ?? 'Value in wei'),
		gas: strOpt(nativeCallOptionDescriptions['gas'] ?? 'Gas limit'),
		gasPrice: strOpt(nativeCallOptionDescriptions['gasPrice'] ?? 'Legacy gas price in wei'),
		maxFeePerGas: strOpt(nativeCallOptionDescriptions['maxFeePerGas'] ?? 'Maximum EIP-1559 fee per gas in wei'),
		maxPriorityFeePerGas: strOpt(
			nativeCallOptionDescriptions['maxPriorityFeePerGas'] ?? 'EIP-1559 priority fee per gas in wei',
		),
		nonce: strOpt(nativeCallOptionDescriptions['nonce'] ?? 'Transaction nonce'),
		blockTag: strOpt(nativeCallOptionDescriptions['blockTag'] ?? 'Local block selector'),
		submit: boolOpt('Submit and mine the transaction (env: TEVM_SUBMIT)', 'submit', false),
		queue: boolOpt('Queue a transaction for later mining (env: TEVM_QUEUE)', 'queue', false),
	}
}
