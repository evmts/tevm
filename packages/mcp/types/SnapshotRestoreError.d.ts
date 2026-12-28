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
    constructor(snapshotId: string, details?: {
        reason?: string;
        workError?: unknown;
    });
    /** Snapshot that failed to restore. */
    snapshotId: string;
    /** Optional reason reported by the revert failure. */
    reason: string | undefined;
    /** Structured diagnostic details matching TEVM error conventions. */
    meta: {
        reason?: string;
        snapshotId: string;
    };
}
//# sourceMappingURL=SnapshotRestoreError.d.ts.map