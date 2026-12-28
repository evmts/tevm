import { encodeErrorResult } from 'viem'
import { describe, expect, it } from 'vitest'
import { decodeSimulateRevert } from './decodeSimulateRevert.js'

const abi = [
	{
		type: 'error',
		name: 'Error',
		inputs: [
			{ name: 'message', type: 'string' },
			{ name: 'code', type: 'uint256' },
		],
	},
	{
		type: 'error',
		name: 'Panic',
		inputs: [
			{ name: 'code', type: 'uint256' },
			{ name: 'detail', type: 'uint256' },
		],
	},
] as const

describe('decodeSimulateRevert', () => {
	it('does not treat custom errors named Error or Panic as the Solidity builtins', () => {
		const errorData = encodeErrorResult({ abi, errorName: 'Error', args: ['custom', 7n] })
		const panicData = encodeErrorResult({ abi, errorName: 'Panic', args: [17n, 7n] })

		expect(decodeSimulateRevert('execution reverted', errorData, abi)).toStrictEqual({
			message: 'execution reverted',
			data: errorData,
			errorName: 'Error',
			args: ['custom', 7n],
		})
		expect(decodeSimulateRevert('execution reverted', panicData, abi)).toStrictEqual({
			message: 'execution reverted',
			data: panicData,
			errorName: 'Panic',
			args: [17n, 7n],
		})
	})
})
