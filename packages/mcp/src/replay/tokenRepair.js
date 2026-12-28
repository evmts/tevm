import { encodeFunctionData } from 'viem'
import { commonAbi } from './commonAbi.js'

/**
 * Finds the approval that should make a failed token call work, so it can be tested before it is suggested. Some
 * tokens, such as USDT, refuse to change an allowance that is not zero.
 *
 * @param {import('./readTokenEvidence.js').TokenEvidence | undefined} token - Token evidence.
 * @returns {{change: string, transaction: import('./types.js').ReplayTransaction} | undefined} Approval to run first.
 *
 * @example
 * ```js
 * import { tokenRepair } from './tokenRepair.js'
 *
 * tokenRepair(undefined) // undefined
 * ```
 */
export const tokenRepair = (token) => {
	if (!token?.spender || (token.shortOf !== 'allowance' && !token.replacesAllowance)) return undefined
	const amount = token.replacesAllowance ? 0n : BigInt(token.needed)
	/** @type {any} */
	const args = [token.spender, amount]
	return {
		change: token.replacesAllowance
			? `the current allowance of ${token.allowance} set to 0 first`
			: `an approval of ${amount} token units from ${token.owner} first`,
		transaction: {
			from: /** @type {import('viem').Address} */ (token.owner),
			to: /** @type {import('viem').Address} */ (token.token),
			data: encodeFunctionData({ abi: commonAbi, functionName: 'approve', args }),
			value: '0x0',
			gas: '0x7a1200',
		},
	}
}
