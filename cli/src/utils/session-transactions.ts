import type { MemoryClient } from '@tevm/memory-client'
import { formatTransaction, type Hex, keccak256, type RpcTransaction, serializeTransaction } from 'viem'

function signedBytes(transaction: RpcTransaction) {
	const tx = formatTransaction(transaction)
	const raw = serializeTransaction({ ...tx, data: tx.input })
	if (keccak256(raw) !== tx.hash) throw new Error(`Cannot preserve pending transaction ${tx.hash}`)
	return raw
}

/**
 * Native state dumps omit the pool. Keep the original order and signatures of
 * surviving transactions, removing mined or replaced entries and appending new ones.
 */
export async function saveSessionTransactions(client: MemoryClient, previous: Hex[] = []): Promise<Hex[]> {
	const { pending, queued } = await client.getTxpoolContent()
	const pool = new Map<Hex, RpcTransaction>()
	for (const bucket of [pending, queued]) {
		for (const sender of Object.values(bucket)) {
			for (const transaction of Object.values(sender)) pool.set(transaction.hash, transaction)
		}
	}
	const retained = previous.filter((raw) => pool.delete(keccak256(raw)))
	return [...retained, ...Array.from(pool.values(), signedBytes)]
}

/** Restore signed transactions only after rebuilding the session head with automining disabled. */
export async function restoreSessionTransactions(client: MemoryClient, transactions: Hex[]) {
	for (const serializedTransaction of transactions) {
		const hash = await client.sendRawTransaction({ serializedTransaction })
		if (hash !== keccak256(serializedTransaction)) throw new Error('Restored transaction hash mismatch')
	}
}
