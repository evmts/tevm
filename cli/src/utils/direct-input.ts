import type { CliActionOptions } from './action-types.js'
import { shouldRunDirectly } from './global-options.js'

/**
 * Read an input that a direct run must supply. The interactive editor starts from `placeholder` instead,
 * because the user reviews it before anything executes.
 *
 * @example
 * ```ts
 * directInput({ json: true }, 'bytecode', '0x00')
 * // throws: Missing required option --bytecode
 * ```
 */
export function directInput(options: CliActionOptions, key: string, placeholder: unknown): unknown {
	const value = options[key]
	if (value !== undefined && value !== '') return value
	if (!shouldRunDirectly(options)) return placeholder
	throw new Error(`Missing required option --${key.replace(/([A-Z])/g, '-$1').toLowerCase()}`)
}

/**
 * Read an input that a direct run may omit. Only the interactive editor starts from `placeholder`.
 *
 * @example
 * ```ts
 * optionalInput({ json: true }, 'data', '0xdeadbeef')
 * // undefined
 * ```
 */
export function optionalInput(options: CliActionOptions, key: string, placeholder: unknown): unknown {
	return options[key] || (shouldRunDirectly(options) ? undefined : placeholder)
}
