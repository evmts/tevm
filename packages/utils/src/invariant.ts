import { DefensiveNullCheckError } from '@tevm/errors'

/**
 * Asserts that `condition` is truthy, throwing `error` (or a lazily constructed
 * `DefensiveNullCheckError`) only when the assertion fails.
 *
 * @param condition - Condition expected to be truthy.
 * @param error - Optional error instance or message to throw on failure.
 * @example
 * ```ts
 * import { invariant } from '@tevm/utils'
 *
 * invariant(value !== undefined, 'Expected value to be defined')
 * ```
 */
export function invariant(condition: unknown, error?: Error | string): asserts condition {
	if (!condition) {
		throw typeof error === 'string' ? new DefensiveNullCheckError(error) : (error ?? new DefensiveNullCheckError())
	}
}
