import { rpc } from './rpc.js'
import { SnapshotRestoreError } from './SnapshotRestoreError.js'

/**
 * Reverts to a snapshot, throwing `SnapshotRestoreError` when the engine refuses or fails.
 *
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {string} snapshotId - Snapshot to restore.
 * @param {unknown} [workError] - The work's own failure, kept as `cause`.
 * @returns {Promise<void>} Resolves once the snapshot is restored.
 */
const restore = async (client, snapshotId, workError) => {
	/** @type {string | undefined} */
	let reason
	try {
		if ((await rpc(client, 'evm_revert', [snapshotId])) === true) return
		reason = 'evm_revert returned false; the snapshot may have been evicted (the engine keeps 64)'
	} catch (error) {
		reason = error instanceof Error ? error.message : String(error)
	}
	throw new SnapshotRestoreError(snapshotId, { reason, ...(workError === undefined ? {} : { workError }) })
}

/**
 * Runs work inside an EVM snapshot and always restores the snapshot afterward.
 * Pending transactions, impersonation, blocks, and state all return to their earlier values.
 * A failed restore throws `SnapshotRestoreError`; when the work also failed, its error is the `cause`.
 *
 * @template T
 * @param {import('@tevm/memory-client').MemoryClient} client - Session client.
 * @param {(snapshotId: string) => Promise<T>} work - Work that may mutate state.
 * @returns {Promise<T>} The work's result after the session state is restored.
 *
 * @example
 * ```js
 * import { withSnapshot } from './withSnapshot.js'
 *
 * const balance = await withSnapshot(client, async () => {
 *   await rpc(client, 'anvil_setBalance', [address, '0x1'])
 *   return rpc(client, 'eth_getBalance', [address, 'latest'])
 * })
 * ```
 */
export const withSnapshot = async (client, work) => {
	const snapshotId = await rpc(client, 'evm_snapshot')
	if (typeof snapshotId !== 'string' || !snapshotId) throw new Error('evm_snapshot returned no snapshot ID')
	/** @type {T} */
	let result
	try {
		result = await work(snapshotId)
	} catch (error) {
		await restore(client, snapshotId, error)
		throw error
	}
	await restore(client, snapshotId)
	return result
}
