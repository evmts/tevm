/**
 * Raised when a replay needed chain state it could not read. The engine reports a failed upstream read as
 * `execution reverted`, so a result produced after one is not evidence of a revert.
 *
 * @example
 * ```js
 * import { ReplayStateError } from './ReplayStateError.js'
 *
 * throw new ReplayStateError(['balance of 0x0000000000000000000000000000000000000001: HTTP 429'])
 * ```
 */
export class ReplayStateError extends Error {
    /** @param {readonly string[]} failures - One line per failed read. */
    constructor(failures: readonly string[]);
    failures: readonly string[];
}
//# sourceMappingURL=ReplayStateError.d.ts.map