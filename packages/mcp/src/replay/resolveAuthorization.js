import { toHex } from 'viem'
import { createRpcStateReader } from './createRpcStateReader.js'

/** EIP-7702 gas for each authorization, and the part returned when the account already exists. */
const GAS_PER_AUTHORIZATION = 25_000n
const REFUND_PER_EXISTING_ACCOUNT = 12_500n

/**
 * Works out what the EIP-7702 authorizations of a transaction do, because the engine's tracer ignores them. An
 * authorization takes effect only when its nonce equals the signer's, and earlier transactions in the block can change
 * that nonce. Call this once, after those transactions and before the transaction itself.
 *
 * @param {Pick<Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>, 'request'>} engine - Engine holding the state before the transaction.
 * @param {import('./types.js').MinedTransaction} transaction - Transaction from the chain.
 * @returns {Promise<import('./types.js').ReplayTransaction>} Transaction with the effect of its authorizations.
 *
 * @example
 * ```js
 * import { resolveAuthorization } from './resolveAuthorization.js'
 *
 * const transaction = await resolveAuthorization(engine, replayCase.transaction)
 * ```
 */
export const resolveAuthorization = async (engine, { signed, ...transaction }) => {
	if (!signed) return transaction
	const state = createRpcStateReader((method, params) => engine.request(method, params), 'latest')
	/** @type {Map<import('viem').Address, import('./types.js').AccountState>} */
	const accounts = new Map()
	/** @param {import('viem').Address} signer */
	const load = async (signer) => {
		const account = await state.account(signer)
		return signer === transaction.from.toLowerCase() ? { ...account, nonce: signed.senderNonce } : account
	}
	let refund = 0n
	for (const { signer, delegate, nonce } of signed.entries) {
		const before = accounts.get(signer) ?? (await load(signer))
		if (BigInt(nonce) !== BigInt(before.nonce)) continue
		if (before.code !== '0x' && !before.code.startsWith('0xef0100')) continue
		if (BigInt(before.nonce) > 0n || BigInt(before.balance) > 0n || before.code !== '0x')
			refund += REFUND_PER_EXISTING_ACCOUNT
		accounts.set(signer, {
			balance: before.balance,
			code: BigInt(delegate) === 0n ? '0x' : `0xef0100${delegate.slice(2).toLowerCase()}`,
			nonce: toHex(BigInt(nonce) + 1n),
		})
	}
	return {
		...transaction,
		authorization: {
			gas: toHex(GAS_PER_AUTHORIZATION * BigInt(signed.count)),
			refund: toHex(refund),
			warm: [...new Set(signed.entries.map((entry) => entry.signer))],
			accounts: [...accounts].map(([address, { code, nonce }]) => ({ address, code, nonce })),
		},
	}
}
