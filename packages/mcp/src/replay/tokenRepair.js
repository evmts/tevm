import { encodeFunctionData, toHex } from 'viem'
import { applyTransaction } from './applyTransaction.js'
import { commonAbi } from './commonAbi.js'

/** @typedef {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} Engine */
/** @typedef {{change: string, apply: (engine: Engine) => Promise<void>}} Repair */

/**
 * Lists changes that could make a failed token call work, simplest first, so they can be tested before one is suggested.
 * Some tokens, such as USDT, refuse to change an allowance that is not zero.
 *
 * @param {import('./readTokenEvidence.js').TokenEvidence | undefined} token - Token evidence.
 * @returns {Repair[]} Changes to make before the transaction.
 *
 * @example
 * ```js
 * import { tokenRepair } from './tokenRepair.js'
 *
 * tokenRepair(undefined) // []
 * ```
 */
export const tokenRepair = (token) => {
	if (!token) return []
	const owner = /** @type {import('viem').Address} */ (token.owner)
	const address = /** @type {import('viem').Address} */ (token.token)
	/** @param {'balanceOf' | 'approve'} functionName @param {unknown[]} args */
	const encode = (functionName, args) =>
		encodeFunctionData({ abi: commonAbi, functionName, args: /** @type {any} */ (args) })
	const { balanceSlot, spender } = token
	if (token.shortOf === 'balance' && balanceSlot) {
		const missing = BigInt(token.needed) - BigInt(token.balanceAtFailure ?? token.balance)
		const wanted = BigInt(token.balance) + missing
		return [
			{
				change: `${missing} more token units in ${owner}`,
				apply: async (engine) => {
					await engine.request('anvil_setStorageAt', [address, balanceSlot, toHex(wanted, { size: 32 })])
					const query = { to: address, data: encode('balanceOf', [owner]), gas: '0x7a1200' }
					if (BigInt(await engine.request('eth_call', [query, 'latest'])) !== wanted)
						throw new Error('The token keeps its balances elsewhere.')
				},
			},
		]
	}
	if (!spender || (token.shortOf !== 'allowance' && !token.replacesAllowance)) return []
	/** @param {bigint[]} amounts @returns {Repair['apply']} */
	const approve = (amounts) => async (engine) => {
		for (const amount of amounts)
			await applyTransaction(engine, {
				...{ from: owner, to: address, data: encode('approve', [spender, amount]) },
				...{ value: '0x0', gas: '0x7a1200' },
			})
	}
	const reset = `the current allowance of ${token.allowance} set to 0 first`
	if (token.replacesAllowance) return [{ change: reset, apply: approve([0n]) }]
	// Earlier calls in the transaction can have spent a part of the allowance.
	const spent = BigInt(token.allowance ?? 0) - BigInt(token.allowanceAtFailure ?? token.allowance ?? 0)
	const amount = BigInt(token.needed) + (spent > 0n ? spent : 0n)
	const approval = `an approval of ${amount} token units from ${owner}`
	return [
		{ change: `${approval} first`, apply: approve([amount]) },
		...(token.allowance === '0' ? [] : [{ change: `${reset}, and then ${approval}`, apply: approve([0n, amount]) }]),
	]
}
