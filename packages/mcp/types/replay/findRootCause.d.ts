export function findRootCause(root: import("./types.js").CallFrame): RootCause | undefined;
/**
 * `path` runs from the transaction to the frame that failed first. `masked` means a caller replaced the original
 * error with different data. `handled` lists failed calls whose caller carried on.
 */
export type RootCause = {
    path: import("./types.js").CallFrame[];
    masked: boolean;
    handled: import("./types.js").CallFrame[];
};
//# sourceMappingURL=findRootCause.d.ts.map