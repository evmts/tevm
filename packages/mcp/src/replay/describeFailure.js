import { sanitizeText } from './sanitizeText.js'

/**
 * @typedef {'revertString' | 'panic' | 'customError' | 'unknownError' | 'emptyRevert' | 'outOfGas' | 'insufficientBalance' | 'writeProtection' | 'invalidOpcode' | 'engineError'} FailureKind
 */

/** @type {ReadonlyArray<readonly [RegExp, FailureKind, string]>} */
const ENGINE_ERRORS = [
	[/out of gas/i, 'outOfGas', 'ran out of gas'],
	[/insufficient balance|insufficient funds/i, 'insufficientBalance', 'sent more ETH than its account holds'],
	[/write protection|static/i, 'writeProtection', 'tried to change state inside a static call'],
	[
		/invalid opcode|invalid jump|stack/i,
		'invalidOpcode',
		'hit an invalid instruction, which is how assert fails in Solidity before 0.8',
	],
]

/** @type {Record<FailureKind, string>} */
const NEXT_STEPS = {
	revertString: 'Find this message in the contract source and check the condition in front of it.',
	panic: 'Check the arithmetic, array index or assertion in the named function with the arguments shown.',
	customError: 'Compare the error arguments with the values the transaction sent.',
	unknownError: 'Pass the contract ABI in `abi` to name this error.',
	emptyRevert:
		'The contract gave no reason. Check for a call to an address without code, a missing function selector, or a require without a message.',
	outOfGas:
		'Raise the gas limit. If a higher limit in `probes` still fails, look for a loop or a call that uses all gas.',
	insufficientBalance: 'Fund the account that sends the ETH, or lower the value.',
	writeProtection: 'Call the function with a normal call instead of a static call.',
	invalidOpcode:
		'Check the arithmetic and assertions in the named function. If the target is not the intended contract, fix the address.',
	engineError: 'Export the replay and report it with this error.',
}

/**
 * Classifies how a frame failed.
 *
 * @param {import('./types.js').CallFrame} frame - Frame that failed first.
 * @param {{kind: 'revertString' | 'panic' | 'customError', text: string} | undefined} decoded - Decoded revert data.
 * @returns {{kind: FailureKind, text: string}} Failure kind and a short phrase.
 *
 * @example
 * ```js
 * import { classifyFailure } from './describeFailure.js'
 *
 * classifyFailure(frame, undefined).kind // 'emptyRevert'
 * ```
 */
export const classifyFailure = (frame, decoded) => {
	if (decoded) return { kind: decoded.kind, text: decoded.text }
	const error = frame.error ?? ''
	for (const [pattern, kind, text] of ENGINE_ERRORS) if (pattern.test(error)) return { kind, text }
	const output = frame.output ?? '0x'
	if (output.length >= 10)
		return { kind: 'unknownError', text: `unknown error ${output.slice(0, 10)} (${(output.length - 2) / 2} bytes)` }
	if (/revert/i.test(error)) return { kind: 'emptyRevert', text: 'reverted without a reason' }
	return { kind: 'engineError', text: `stopped with "${sanitizeText(error, 80)}"` }
}

/**
 * Picks the most useful next step. A probe that made the transaction succeed is stronger evidence than the kind.
 *
 * @param {FailureKind} kind - Failure kind.
 * @param {import('./probeCauses.js').Probe[]} probes - Tested changes.
 * @returns {string} One instruction.
 *
 * @example
 * ```js
 * import { nextStep } from './describeFailure.js'
 *
 * nextStep('outOfGas', [])
 * ```
 */
export const nextStep = (kind, probes) => {
	const fix = probes.find((probe) => probe.result === 'succeeds')
	if (!fix) return NEXT_STEPS[kind]
	return `The same transaction succeeds with ${fix.change}. It then uses ${fix.gasUsed} gas.`
}
