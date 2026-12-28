/**
 * Reports that a snapshot could not be restored, so session state may have leaked.
 * When the snapshotted work had already failed, that failure is kept as `cause` and named in the message.
 *
 * @example
 * ```js
 * import { SnapshotRestoreError } from '@tevm/mcp'
 *
 * const cause = new Error('Call failed')
 * const error = new SnapshotRestoreError('0x2', { reason: 'Snapshot evicted', workError: cause })
 * if (error.cause !== cause) throw error
 * ```
 */
export class SnapshotRestoreError extends Error {
	/**
	 * @param {string} snapshotId - Snapshot that failed to restore.
	 * @param {{reason?: string, workError?: unknown}} [details] - Revert failure reason and the work's own error.
	 */
	constructor(snapshotId, details = {}) {
		const reason = details.reason ? ` (${details.reason})` : ''
		const work =
			details.workError === undefined
				? ''
				: `; the work had already failed: ${details.workError instanceof Error ? details.workError.message : String(details.workError)}`
		super(
			`Snapshot ${snapshotId} could not be restored${reason}${work}`,
			details.workError === undefined ? undefined : { cause: details.workError },
		)
		this.name = 'SnapshotRestoreError'
		/** Snapshot that failed to restore. */
		this.snapshotId = snapshotId
		/** Optional reason reported by the revert failure. */
		this.reason = details.reason
		/** Structured diagnostic details matching TEVM error conventions. */
		this.meta = {
			snapshotId,
			...(details.reason ? { reason: details.reason } : {}),
		}
	}
}
