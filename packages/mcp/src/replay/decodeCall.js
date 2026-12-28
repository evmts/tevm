import { decodeErrorResult, decodeFunctionData, toFunctionSelector } from 'viem'
import { toJsonValue } from '../toJsonValue.js'
import { sanitizeText } from './sanitizeText.js'

/** @typedef {{name: string, args: Array<{name: string, type: string, value: string}>}} Decoded */

const PANICS = /** @type {Record<string, string>} */ ({
	1: 'assert failed',
	17: 'arithmetic overflow or underflow',
	18: 'division or modulo by zero',
	33: 'invalid enum value',
	34: 'corrupt storage byte array',
	49: 'pop on an empty array',
	50: 'array index out of bounds',
	65: 'out of memory',
	81: 'call to an uninitialized function pointer',
})

/** @param {unknown} value */
const show = (value) =>
	sanitizeText(value !== null && typeof value === 'object' ? JSON.stringify(toJsonValue(value)) : String(value))

/**
 * @param {string} name
 * @param {readonly import('viem').AbiParameter[]} inputs
 * @param {readonly unknown[]} values
 * @returns {Decoded}
 */
const label = (name, inputs, values) => ({
	name: sanitizeText(name, 64),
	args: values.map((value, index) => ({
		name: sanitizeText(inputs[index]?.name || `arg${index}`, 64),
		type: inputs[index]?.type ?? 'unknown',
		value: show(value),
	})),
})

/**
 * Names a called function and its arguments.
 * @param {import('viem').Hex} input - Calldata.
 * @param {import('viem').Abi} abi - Candidate ABI.
 * @returns {Decoded | undefined} `undefined` when the ABI has no matching function.
 * @example
 * ```js
 * import { decodeCall } from './decodeCall.js'
 * import { commonAbi } from './commonAbi.js'
 *
 * decodeCall('0xd0e30db0', commonAbi)?.name // 'deposit'
 * ```
 */
export const decodeCall = (input, abi) => {
	if (input.length < 10) return undefined
	try {
		const { functionName, args = [] } = decodeFunctionData({ abi, data: input })
		const item = abi.find(
			(entry) => entry.type === 'function' && toFunctionSelector(entry) === input.slice(0, 10).toLowerCase(),
		)
		return label(functionName, item?.type === 'function' ? item.inputs : [], /** @type {unknown[]} */ (args))
	} catch {
		return undefined
	}
}

/**
 * Names a Solidity error and its arguments.
 * @param {import('viem').Hex} data - Revert data.
 * @param {import('viem').Abi} abi - Candidate ABI. `Error(string)` and `Panic(uint256)` always decode.
 * @returns {(Decoded & {kind: 'revertString' | 'panic' | 'customError', text: string}) | undefined} Decoded error.
 * @example
 * ```js
 * import { decodeError } from './decodeCall.js'
 *
 * decodeError('0x', []) // undefined
 * ```
 */
export const decodeError = (data, abi) => {
	if (data.length < 10) return undefined
	try {
		const { errorName, args = [], abiItem } = decodeErrorResult({ abi, data })
		const values = /** @type {unknown[]} */ (args)
		const decoded = label(errorName, 'inputs' in abiItem ? abiItem.inputs : [], values)
		if (errorName === 'Error') return { ...decoded, kind: 'revertString', text: `"${show(values[0])}"` }
		if (errorName === 'Panic') {
			const code = String(values[0])
			return { ...decoded, kind: 'panic', text: `Panic(${code}): ${PANICS[code] ?? 'unknown panic code'}` }
		}
		return {
			...decoded,
			kind: 'customError',
			text: `${decoded.name}(${decoded.args.map((arg) => `${arg.name}: ${arg.value}`).join(', ')})`,
		}
	} catch {
		return undefined
	}
}

/**
 * Names an error from verified ABIs first, and then from names that a public signature list suggests. The text of a
 * suggested name says where it comes from.
 * @param {import('viem').Hex} data - Revert data.
 * @param {import('viem').Abi} abi - Verified and common ABI.
 * @param {import('viem').Abi} [guesses] - Suggested ABI.
 * @returns {(NonNullable<ReturnType<typeof decodeError>> & {isGuess?: true}) | undefined} Decoded error.
 * @example
 * ```js
 * import { nameError } from './decodeCall.js'
 *
 * nameError('0x', [], []) // undefined
 * ```
 */
export const nameError = (data, abi, guesses = []) => {
	const known = decodeError(data, abi)
	if (known) return known
	const guess = decodeError(data, guesses)
	return guess && { ...guess, text: `${guess.text} (name from a public signature list)`, isGuess: true }
}
