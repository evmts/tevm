/**
 * @typedef {ReturnType<typeof import('./createSessionManager.js').createSessionManager>} Sessions
 */
/**
 * MCP handlers for agent workflows: impersonation, snapshots, ERC-20 deals, bundle simulation, and tracing.
 *
 * @type {Record<string, (args: never, sessions: Sessions) => Promise<unknown>>}
 *
 * @example
 * ```js
 * import { agentTools } from './agentTools.js'
 *
 * const { snapshotId } = await agentTools.evm_snapshot({ session }, sessions)
 * ```
 */
export const agentTools: Record<string, (args: never, sessions: Sessions) => Promise<unknown>>;
export type Sessions = ReturnType<typeof import("./createSessionManager.js").createSessionManager>;
//# sourceMappingURL=agentTools.d.ts.map