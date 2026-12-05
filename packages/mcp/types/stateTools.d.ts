/**
 * MCP handlers that inspect or directly modify chain state.
 *
 * @type {Record<string, (args: never, sessions: Sessions) => Promise<unknown>>}
 *
 * @example
 * ```js
 * import { stateTools } from './stateTools.js'
 *
 * await stateTools.evm_mine({ session, blockCount: 1 }, sessions)
 * ```
 */
export const stateTools: Record<string, (args: never, sessions: Sessions) => Promise<unknown>>;
export type Sessions = ReturnType<typeof import("./createSessionManager.js").createSessionManager>;
//# sourceMappingURL=stateTools.d.ts.map