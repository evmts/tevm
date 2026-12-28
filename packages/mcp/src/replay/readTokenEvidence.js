import { decodeFunctionResult, encodeFunctionData } from 'viem'
import { commonAbi } from './commonAbi.js'

/** @typedef {{token: string, owner: string, needed: string, balance: string, spender?: string, allowance?: string, shortOf?: 'balance' | 'allowance', replacesAllowance?: true}} TokenEvidence */

/**
 * Reads the token balance, and the allowance where one applies, when the failing call moves or approves ERC-20 tokens. Many
 * tokens revert without these numbers, and older ones revert without any message.
 *
 * The values are from before the transaction. A transaction that moves the same token earlier can change them.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Engine holding the state before the transaction.
 * @param {import('./types.js').CallFrame[]} path - Frames from the transaction to the failing call.
 * @param {import('./decodeCall.js').Decoded | undefined} call - Decoded failing call.
 * @returns {Promise<TokenEvidence | undefined>} `undefined` when the call is not a token transfer or approval.
 *
 * @example
 * ```js
 * import { readTokenEvidence } from './readTokenEvidence.js'
 *
 * const token = await readTokenEvidence(engine, path, call)
 * ```
 */
export const readTokenEvidence = async (engine, path, call) => {
	const types = call?.args.map((arg) => arg.type).join()
	const isTransfer = call?.name === 'transfer' && types === 'address,uint256'
	const isTransferFrom = call?.name === 'transferFrom' && types === 'address,address,uint256'
	const isApprove = call?.name === 'approve' && types === 'address,uint256'
	if (!call || (!isTransfer && !isTransferFrom && !isApprove)) return undefined
	// Behind proxies, the last frame that is not a delegate call has the token's address and the real caller.
	const outer = path.findLast((frame) => frame.type !== 'DELEGATECALL' && frame.type !== 'CALLCODE')
	if (!outer?.to) return undefined
	const token = outer.to
	/** @param {'balanceOf' | 'allowance'} functionName @param {string[]} args */
	const read = async (functionName, args) => {
		const data = encodeFunctionData({ abi: commonAbi, functionName, args: /** @type {any} */ (args) })
		const result = await engine.request('eth_call', [{ to: token, data, gas: '0x7a1200' }, 'latest'])
		return /** @type {bigint} */ (decodeFunctionResult({ abi: commonAbi, functionName, data: result }))
	}
	const owner = /** @type {string} */ (isTransferFrom ? call.args[0]?.value : outer.from)
	const spender = isTransferFrom ? outer.from : isApprove ? call.args[0]?.value : undefined
	const needed = BigInt(/** @type {string} */ (call.args.at(-1)?.value))
	try {
		const balance = await read('balanceOf', [owner])
		const allowance = spender ? await read('allowance', [owner, spender]) : undefined
		const shortOf = isApprove
			? undefined
			: balance < needed
				? 'balance'
				: allowance !== undefined && allowance < needed
					? 'allowance'
					: undefined
		return {
			token,
			owner,
			needed: needed.toString(),
			balance: balance.toString(),
			...(spender === undefined || allowance === undefined ? {} : { spender, allowance: allowance.toString() }),
			...(shortOf ? { shortOf } : {}),
			...(isApprove && needed > 0n && allowance ? { replacesAllowance: true } : {}),
		}
	} catch {
		return undefined
	}
}
