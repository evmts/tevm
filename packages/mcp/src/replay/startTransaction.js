import { padHex, toHex } from 'viem'

const WARM_ADDRESS_GAS = 2_400n
const BASE_GAS = 21_000n

/**
 * Counts EIP-7623 calldata tokens: 1 for a zero byte and 4 for any other.
 * @param {string} data
 */
const calldataTokens = (data) =>
	BigInt((data.length - 2) / 2) * 4n -
	3n * BigInt((data.slice(2).match(/../g) ?? []).filter((byte) => byte === '00').length)

/**
 * Applies the parts of a transaction that the engine's tracer ignores, and returns the call to trace. Running it again
 * on the same engine changes nothing.
 *
 * With authorizations, the call also lists the signers, which are cheap to read afterwards, and unused addresses. Their
 * fixed price keeps the reported gas above the EIP-7623 calldata minimum, which would otherwise hide the execution gas.
 * `totalGas` takes the price of both out again.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Open engine.
 * @param {import('./types.js').ReplayTransaction} transaction - Transaction to start.
 * @returns {Promise<{call: Omit<import('./types.js').ReplayTransaction, 'authorization'>, totalGas: (gasUsed: import('viem').Hex) => import('viem').Hex}>}
 *   Parameters for `debug_traceCall`, and a function that converts the traced gas into the gas a receipt reports.
 *
 * @example
 * ```js
 * import { startTransaction } from './startTransaction.js'
 *
 * const { call } = await startTransaction(engine, transaction)
 * ```
 */
export const startTransaction = async (engine, { authorization, ...call }) => {
	if (!authorization) return { call, totalGas: (gasUsed) => gasUsed }
	for (const { address, code, nonce } of authorization.accounts) {
		await engine.request('anvil_setCode', [address, code])
		await engine.request('anvil_setNonce', [address, nonce])
	}
	const charged = BigInt(authorization.gas)
	const available = BigInt(call.gas) - charged
	if (available < 0n) throw new Error('The gas limit does not cover the authorizations.')
	const tokens = calldataTokens(call.data)
	const minimum = BASE_GAS + 10n * tokens
	const unused = Array.from({ length: Number((6n * tokens) / WARM_ADDRESS_GAS) + 1 }, (_, index) =>
		padHex(toHex((0x7702n << 128n) + BigInt(index)), { size: 20 }),
	)
	const listed = [...authorization.warm, ...unused]
	const padding = WARM_ADDRESS_GAS * BigInt(listed.length)
	return {
		call: {
			...call,
			gas: toHex(available + padding),
			accessList: [...(call.accessList ?? []), ...listed.map((address) => ({ address, storageKeys: [] }))],
		},
		totalGas: (gasUsed) => {
			const spent = BigInt(gasUsed) - padding + charged
			// EIP-3529 limits a refund to a fifth of the gas used.
			const refund = BigInt(authorization.refund) < spent / 5n ? BigInt(authorization.refund) : spent / 5n
			return toHex(spent - refund > minimum ? spent - refund : minimum)
		},
	}
}
