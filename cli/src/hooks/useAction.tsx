import JSONBig from 'json-bigint'
import { useMemo } from 'react'

import type { CliActionOptions, CliClient } from '../utils/action-types.js'
import { executeDirectAction } from '../utils/execute-direct-action.js'
import { shouldRunDirectly } from '../utils/global-options.js'
import { formatHumanResult, formatJsonFailure, formatJsonSuccess } from '../utils/output.js'
import { useCommandTask } from './useCommandTask.js'
import { useInteractiveAction } from './useInteractiveAction.js'

const JSON_BIG = JSONBig({ useNativeBigInt: true, protoAction: 'ignore', constructorAction: 'ignore' })

/**
 * Helper function to load options from environment variables
 * @param {string} name - The name of the environment variable (without prefix)
 * @param {string} prefix - The prefix to use (default: TEVM_)
 * @returns {string|undefined} - The value from the environment variable or undefined if not set
 */
export const envVar = (name: string, prefix = 'TEVM_'): string | undefined => {
	// Check import.meta.env first (for browser environments), then fall back to process.env
	const importMetaEnv = import.meta.env as Record<string, string | undefined>
	return importMetaEnv?.[`${prefix}${name.toUpperCase()}`] || process.env[`${prefix}${name.toUpperCase()}`]
}

/**
 * Options for the useAction hook
 */
export interface UseActionOptions<TParams, TResult> {
	/** Action name to execute */
	actionName: string

	/** Options passed from the command line */
	options: CliActionOptions

	/** Default values for unspecified options */
	defaultValues: CliActionOptions

	/** Descriptions for each option (used for help text) */
	optionDescriptions: Record<string, string>

	/** Function to create action parameters from options */
	createParams: (options: CliActionOptions) => TParams | Promise<TParams>

	/** Function to execute the action using the client */
	executeAction: (client: CliClient, params: TParams) => Promise<TResult>
}

function applyEnvironment(
	options: CliActionOptions,
	defaultValues: CliActionOptions,
	descriptions: Record<string, string>,
): CliActionOptions {
	const enhanced = { ...options }
	for (const key of Object.keys(descriptions)) {
		const envKey = key.replace(/([A-Z])/g, '_$1').toLowerCase()
		enhanced[key] = options[key] ?? envVar(envKey) ?? defaultValues[key]
	}
	enhanced['json'] = options['json'] === true || envVar('json') === 'true'
	enhanced['session'] = options['session'] ?? envVar('session')
	return enhanced
}

function formatActionResult(actionName: string, options: CliActionOptions, result: unknown, error: Error | null) {
	const command = actionName
		.replace(/^tevm/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1-$2')
		.replace(/^-/, '')
		.toLowerCase()
	const session = typeof options['session'] === 'string' ? options['session'] : undefined
	const json = options['json'] === true
	const formattedResult =
		result == null
			? undefined
			: json
				? formatJsonSuccess(command, result, session)
				: formatHumanResult(command, result, options)
	return {
		actionName: command,
		formattedResult,
		formattedError: error && json ? formatJsonFailure(command, error, session) : undefined,
	}
}

/** Execute an action directly or open the interactive editor, then format its result for the CLI. */
export function useAction<TParams, TResult>(action: UseActionOptions<TParams, TResult>) {
	const { actionName, options, defaultValues, optionDescriptions, createParams, executeAction } = action
	const baseOptions = useMemo(
		() => applyEnvironment(options, defaultValues, optionDescriptions),
		[options, defaultValues, optionDescriptions],
	)
	const direct = shouldRunDirectly(baseOptions)
	const key = `${actionName}:${JSON_BIG.stringify(baseOptions)}`
	const interactive = useInteractiveAction(key, actionName, baseOptions, createParams, !direct)
	const execution = useCommandTask(
		key,
		() => executeDirectAction({ actionName, createParams, executeAction }, baseOptions),
		direct,
	)
	const editorActive = interactive.editorActive && !direct
	const error = editorActive ? null : (interactive.error ?? execution.error)
	const result = editorActive ? undefined : (interactive.data ?? execution.data)
	return {
		...formatActionResult(actionName, baseOptions, result, error),
		isInteractiveLoading: interactive.isLoading && !editorActive,
		isActionLoading: execution.isLoading,
		isInstallingDeps: interactive.isLoading && !editorActive,
		interactiveError: editorActive ? null : interactive.error,
		actionError: execution.error,
		options: baseOptions,
		editorActive,
	}
}
