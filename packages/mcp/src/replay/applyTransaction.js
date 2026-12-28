import { padHex, toHex } from 'viem'
import { startTransaction } from './startTransaction.js'

const ZERO_WORD = `0x${'0'.repeat(64)}`

/**
 * Commits a transaction's state changes to the open engine without adding a block, so several transactions can share
 * one block environment in their original order.
 *
 * @param {Awaited<ReturnType<typeof import('./openReplayEngine.js').openReplayEngine>>} engine - Open engine.
 * @param {import('./types.js').ReplayTransaction} transaction - Earlier transaction in the same block.
 * @returns {Promise<void>}
 *
 * @example
 * ```js
 * import { applyTransaction } from './applyTransaction.js'
 *
 * await applyTransaction(engine, earlierTransaction)
 * ```
 */
export const applyTransaction = async (engine, transaction) => {
	/** @type {Record<'pre' | 'post', Record<string, {balance?: string, nonce?: number, code?: string, storage?: Record<`0x${string}`, `0x${string}`>}>>} */
	const { pre, post } = await engine.request('debug_traceCall', [
		(await startTransaction(engine, transaction)).call,
		'latest',
		{ tracer: 'prestateTracer', tracerConfig: { diffMode: true } },
	])
	for (const [address, change] of Object.entries(post)) {
		if (change.balance !== undefined) await engine.request('anvil_setBalance', [address, change.balance])
		if (change.nonce !== undefined) await engine.request('anvil_setNonce', [address, toHex(change.nonce)])
		if (change.code !== undefined) await engine.request('anvil_setCode', [address, change.code])
		for (const [slot, value] of Object.entries(change.storage ?? {}))
			await engine.request('anvil_setStorageAt', [
				address,
				slot,
				padHex(/** @type {`0x${string}`} */ (value), { size: 32 }),
			])
	}
	// Geth's diff omits slots that were cleared from `post`.
	for (const [address, before] of Object.entries(pre))
		for (const slot of Object.keys(before.storage ?? {}))
			if (post[address]?.storage?.[/** @type {`0x${string}`} */ (slot)] === undefined)
				await engine.request('anvil_setStorageAt', [address, slot, ZERO_WORD])
}
