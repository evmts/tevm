/**
 * @typedef {{
 *   path: import('./types.js').CallFrame[],
 *   masked: boolean,
 *   handled: import('./types.js').CallFrame[]
 * }} RootCause
 * `path` runs from the transaction to the frame that failed first. `masked` means a caller replaced the original
 * error with different data. `handled` lists failed calls whose caller carried on.
 */

const OUT_OF_GAS = /out of gas/i

/** @param {import('./types.js').CallFrame} frame @returns {import('./types.js').CallFrame[]} */
const failedInside = (frame) =>
	(frame.calls ?? []).flatMap((call) => [...(call.error ? [call] : []), ...failedInside(call)])

/**
 * Finds the call that caused a transaction to fail.
 *
 * A failed child is the cause of its parent's failure when the parent returned the child's exact error data, or when
 * the child was the parent's last call. The second rule covers callers that replace the error, such as
 * `require(success, "call failed")`; the result is then marked `masked`.
 *
 * @param {import('./types.js').CallFrame} root - Top frame of a call tree.
 * @returns {RootCause | undefined} The cause, or `undefined` when the top frame succeeded.
 *
 * @example
 * ```js
 * import { findRootCause } from './findRootCause.js'
 *
 * const cause = findRootCause(frame)
 * const failing = cause?.path.at(-1)
 * ```
 */
export const findRootCause = (root) => {
	if (!root.error) return undefined
	const path = [root]
	let masked = false
	let frame = root
	for (;;) {
		const calls = frame.calls ?? []
		const output = frame.output ?? '0x'
		const last = calls.at(-1)
		const bubbled = output === '0x' ? undefined : calls.findLast((call) => call.error && call.output === output)
		// A caller that ran out of gas failed on its own, unless its last call used the gas up.
		const isCause = last?.error && (!OUT_OF_GAS.test(frame.error ?? '') || OUT_OF_GAS.test(last.error))
		const next = bubbled ?? (isCause ? last : undefined)
		if (!next) break
		if ((next.output ?? '0x') !== output) masked = true
		path.push(next)
		frame = next
	}
	const blamed = new Set(path)
	return { path, masked, handled: failedInside(root).filter((call) => !blamed.has(call)) }
}
