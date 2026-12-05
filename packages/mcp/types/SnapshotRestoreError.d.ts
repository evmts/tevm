/**
 * Reports that a snapshot could not be restored, so session state may have leaked.
 * When the snapshotted work had already failed, that failure is kept as `cause` and named in the message.
 *
 * @example
 * ```js
 * import { SnapshotRestoreError } from './SnapshotRestoreError.js'
 *
 * try {
 *   await withSnapshot(client, work)
 * } catch (error) {
 *   if (error instanceof SnapshotRestoreError) throw error
 * }
 * ```
 */
export class SnapshotRestoreError extends Error {
    /**
     * @param {string} snapshotId - Snapshot that failed to restore.
     * @param {{reason?: string, workError?: unknown}} [details] - Revert failure reason and the work's own error.
     */
    constructor(snapshotId: string, details?: {
        reason?: string;
        workError?: unknown;
    });
    /** Snapshot that failed to restore. */
    snapshotId: string;
}
//# sourceMappingURL=SnapshotRestoreError.d.ts.map