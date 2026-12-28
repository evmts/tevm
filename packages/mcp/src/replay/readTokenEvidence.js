import { decodeFunctionResult, encodeFunctionData } from 'viem'
import { commonAbi } from './commonAbi.js'
import { toWord } from './readFailureEvidence.js'

/** @typedef {{token: string, owner: string, needed: string, balance: string, spender?: string, allowance?: string, shortOf?: 'balance' | 'allowance', replacesAllowance?: true, usedEarlier?: true, balanceAtFailure?: string, allowanceAtFailure?: string, balanceSlot?: import('viem').Hex}} TokenEvidence */

/**
 * Tells whether an earlier call in the same transaction could have changed the token's balances.
 * @param {import('./types.js').CallFrame[]} path
 * @param {string} token
 */
const isUsedEarlier = (path, token) => {
	/** @param {import('./types.js').CallFrame} frame @returns {boolean} */
	const uses = (frame) =>
		!frame.error &&
		frame.type !== 'STATICCALL' &&
		((frame.type === 'CALL' && frame.to?.toLowerCase() === token.toLowerCase()) || (frame.calls ?? []).some(uses))
	return path.some((frame, index) => {
		const calls = frame.calls ?? []
		const next = path[index + 1]
		return next !== undefined && calls.slice(0, calls.indexOf(next)).some(uses)
	})
}

/** Solidity and Vyper place mapping values at hashes, far above the slots of plain variables. */
const FIRST_HASHED_SLOT = 1n << 128n

/**
 * Reads the token balance, and the allowance where one applies, when the failing call moves or approves ERC-20 tokens. Many
 * tokens revert without these numbers, and older ones revert without any message.
 *
 * The values are from before the transaction. When an earlier call in the transaction used the same token, they can differ
 * at the failing call. `usedEarlier` is then set, and the values at the failing call are taken from the slots that it
 * loaded. A shortage is claimed only when they show one.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Engine holding the state before the transaction.
 * @param {import('./types.js').CallFrame[]} path - Frames from the transaction to the failing call.
 * @param {import('./decodeCall.js').Decoded | undefined} call - Decoded failing call.
 * @param {ReadonlyMap<string, bigint>} [reads] - Slots that the failing call loaded, with their values.
 * @returns {Promise<TokenEvidence | undefined>} `undefined` when the call is not a token transfer or approval.
 *
 * @example
 * ```js
 * import { readTokenEvidence } from './readTokenEvidence.js'
 *
 * const token = await readTokenEvidence(engine, path, call)
 * ```
 */
export const readTokenEvidence = async (engine, path, call, reads = new Map()) => {
	const types = call?.args.map((arg) => arg.type).join()
	const isTransfer = call?.name === 'transfer' && types === 'address,uint256'
	const isTransferFrom = call?.name === 'transferFrom' && types === 'address,address,uint256'
	const isApprove = call?.name === 'approve' && types === 'address,uint256'
	if (!call || (!isTransfer && !isTransferFrom && !isApprove)) return undefined
	// Behind proxies, the last frame that is not a delegate call has the token's address and the real caller.
	const outer = path.findLast((frame) => frame.type !== 'DELEGATECALL' && frame.type !== 'CALLCODE')
	if (!outer?.to) return undefined
	const token = outer.to
	const needed = BigInt(/** @type {string} */ (call.args.at(-1)?.value))
	const usedEarlier = isUsedEarlier(path, token)
	/**
	 * Reads a value before the transaction and, when it can differ, at the failing call.
	 * @param {'balanceOf' | 'allowance'} functionName @param {string[]} args
	 */
	const read = async (functionName, args) => {
		const data = encodeFunctionData({ abi: commonAbi, functionName, args: /** @type {any} */ (args) })
		const query = { to: token, data, gas: '0x7a1200' }
		const result = await engine.request('eth_call', [query, 'latest'])
		const before = /** @type {bigint} */ (decodeFunctionResult({ abi: commonAbi, functionName, data: result }))
		if (!usedEarlier && before >= needed) return { before, now: before }
		/** @type {{structLogs: Array<{op: string, stack?: string[]}>}} */
		const { structLogs } = await engine
			.request('debug_traceCall', [query, 'latest', { disableStorage: true }])
			.catch(() => ({ structLogs: [] }))
		const slots = structLogs.flatMap(({ op, stack }, index) => {
			if (op !== 'SLOAD') return []
			const slot = toWord(stack?.at(-1))
			const holds = BigInt(toWord(structLogs[index + 1]?.stack?.at(-1))) === before
			return holds && BigInt(slot) >= FIRST_HASHED_SLOT ? [slot] : []
		})
		const [slot, ...others] = new Set(slots)
		const only = others.length === 0 ? slot : undefined
		return { before, slot: only, now: usedEarlier ? only && reads.get(only) : before }
	}
	const owner = /** @type {string} */ (isTransferFrom ? call.args[0]?.value : outer.from)
	const spender = isTransferFrom ? outer.from : isApprove ? call.args[0]?.value : undefined
	try {
		const balance = await read('balanceOf', [owner])
		const allowance = spender ? await read('allowance', [owner, spender]) : undefined
		/** @param {{now: bigint | undefined} | undefined} value */
		const isShort = (value) => !isApprove && value?.now !== undefined && value.now < needed
		const shortOf = isShort(balance) ? 'balance' : isShort(allowance) ? 'allowance' : undefined
		/** @param {string} name @param {{now: bigint | undefined} | undefined} value */
		const atFailure = (name, value) => (usedEarlier && value?.now !== undefined ? { [name]: value.now.toString() } : {})
		return {
			token,
			owner,
			needed: needed.toString(),
			balance: balance.before.toString(),
			...(spender === undefined || allowance === undefined ? {} : { spender, allowance: allowance.before.toString() }),
			...(shortOf ? { shortOf } : {}),
			...(shortOf === 'balance' && balance.slot ? { balanceSlot: balance.slot } : {}),
			...(usedEarlier ? { usedEarlier: true } : {}),
			...atFailure('balanceAtFailure', balance),
			...atFailure('allowanceAtFailure', allowance),
			...(isApprove && needed > 0n && allowance?.before ? { replacesAllowance: true } : {}),
		}
	} catch {
		return undefined
	}
}
