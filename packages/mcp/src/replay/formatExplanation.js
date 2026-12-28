const MAX_ARGUMENT = 90

/** @param {string} value */
const short = (value) => (value.length > MAX_ARGUMENT ? `${value.slice(0, MAX_ARGUMENT)}…` : value)

/** @param {any} frame */
const frameLabel = (frame) => {
	const name = frame.function
		? `${frame.function}(${frame.args.map((/** @type {any} */ arg) => `${arg.name}: ${short(arg.value)}`).join(', ')})`
		: (frame.selector ?? '')
	return [frame.contract ?? frame.address ?? 'new contract', name].filter(Boolean).join('.')
}

/**
 * Formats an explanation for a terminal.
 *
 * @param {Record<string, any>} explanation - Result of `evm_explain_revert`.
 * @param {ReadonlyArray<Record<string, any>>} [files] - Results of `evm_export_replay`.
 * @returns {string} Plain text without color codes.
 *
 * @example
 * ```js
 * import { formatExplanation } from './formatExplanation.js'
 *
 * console.log(formatExplanation(explanation))
 * ```
 */
export const formatExplanation = (explanation, files = []) => {
	const { summary, nextStep, receiptMatch, callPath = [], probes = [], evidence, cause, warnings = [] } = explanation
	const lines = [summary, '', `Next     ${nextStep}`, `Checked  ${receiptMatch.detail}`]
	if (cause?.masked) lines.push(`Note     ${cause.masked}`)
	for (const warning of warnings) lines.push(`Warning  ${warning}`)
	if (callPath.length > 0) {
		lines.push('', 'Call path')
		callPath.forEach((/** @type {any} */ frame, /** @type {number} */ depth) => {
			const last = depth === callPath.length - 1
			lines.push(`${'  '.repeat(depth + 1)}${last ? '✗' : '↳'} ${frame.type} ${frameLabel(frame)}`)
		})
	}
	if (evidence?.storageReads?.length > 0) {
		lines.push('', 'Last storage reads before the failure')
		for (const { slot, value } of evidence.storageReads) lines.push(`  ${slot} = ${BigInt(value)}`)
	}
	if (probes.length > 0) {
		lines.push('', 'Tested changes')
		for (const probe of probes) lines.push(`  ${probe.result.padEnd(19)} ${probe.change}`)
	}
	for (const file of files)
		lines.push('', `Saved ${file['path']} (${Math.ceil(file['bytes'] / 1024)} KiB)`, `  ${file['run']}`)
	return lines.join('\n')
}
