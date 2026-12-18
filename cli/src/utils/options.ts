/**
 * Utility functions for handling CLI options.
 */

import { option } from 'pastel'
import { z } from 'zod'
import { envVar } from '../hooks/useAction.js'
import { commonOptionDescriptions } from './action-types.js'
import { parseEnvBoolean } from './cli-parsers.js'

/** Create an optional string option with a Pastel description. */
export function strOpt(description: string, defaultValueDescription?: string) {
	return z
		.string()
		.optional()
		.describe(option({ description, ...(defaultValueDescription ? { defaultValueDescription } : {}) }))
}

/** Create a required string option with a Pastel description. */
export function reqStrOpt(description: string) {
	return z.string().describe(option({ description }))
}

/** Create a boolean option backed by an optional `TEVM_*` environment variable. */
export function boolOpt(description: string, envKey?: string, defaultValue = false, alias?: string) {
	const resolvedDefault = envKey ? parseEnvBoolean(envVar(envKey), defaultValue) : defaultValue
	return z
		.boolean()
		.default(resolvedDefault)
		.describe(
			option({
				description,
				defaultValueDescription: String(defaultValue),
				...(alias ? { alias } : {}),
			}),
		)
}

/** Create an optional numeric option with a Pastel description. */
export function numOpt(description: string) {
	return z.number().optional().describe(option({ description }))
}

/**
 * Creates common CLI options used across action commands.
 */
export function createCommonOptions() {
	return {
		local: boolOpt('Use an isolated native node without a fork', 'local', false),
		run: boolOpt('Run directly without interactive parameter editing (env: TEVM_RUN)', 'run', false, 'r'),
		rpc: z
			.string()
			.default(envVar('rpc') || 'http://localhost:8545')
			.describe(
				option({
					description: commonOptionDescriptions.rpc,
					defaultValueDescription: 'http://localhost:8545',
				}),
			),
		json: boolOpt('Emit the stable machine-readable JSON envelope (env: TEVM_JSON)', 'json', false),
		session: strOpt('Load and persist a named local fork session (env: TEVM_SESSION)'),
	}
}

/**
 * Creates block selection options (`--block-tag` and `--block-number`).
 */
export function createBlockOptions() {
	return {
		blockTag: strOpt(commonOptionDescriptions.blockTag, 'latest'),
		blockNumber: strOpt('Block number (env: TEVM_BLOCK_NUMBER)'),
	}
}

/**
 * Creates options for address-based commands.
 */
export function createAddressOptions() {
	return {
		address: reqStrOpt(commonOptionDescriptions.address),
		...createCommonOptions(),
	}
}

/**
 * Creates contract options for contract-related commands.
 */
export function createContractOptions() {
	return {
		address: reqStrOpt(commonOptionDescriptions.address),
		abi: reqStrOpt(commonOptionDescriptions.abi),
		...createCommonOptions(),
	}
}

/**
 * Creates options for contract read operations.
 */
export function createReadContractOptions() {
	return {
		address: reqStrOpt(commonOptionDescriptions.address),
		abi: reqStrOpt(commonOptionDescriptions.abi),
		functionName: reqStrOpt(commonOptionDescriptions.functionName),
		args: strOpt(commonOptionDescriptions.args),
		...createCommonOptions(),
	}
}
