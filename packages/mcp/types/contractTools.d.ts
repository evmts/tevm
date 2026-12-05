/**
 * MCP handlers for contract reads, writes, and deployments.
 *
 * @type {Record<string, (args: never, sessions: Sessions) => Promise<unknown>>}
 *
 * @example
 * ```js
 * import { contractTools } from './contractTools.js'
 *
 * await contractTools.evm_call_contract({ session, address, signature: 'value()', args: [] }, sessions)
 * ```
 */
export const contractTools: Record<string, (args: never, sessions: Sessions) => Promise<unknown>>;
export type Sessions = ReturnType<typeof import("./createSessionManager.js").createSessionManager>;
export type ContractInput = {
    session: string;
    address: `0x${string}`;
    abi?: ReadonlyArray<unknown>;
    signature?: string;
    functionName?: string;
    args: unknown[];
    from?: `0x${string}`;
    value?: string;
    gasLimit?: string;
};
export type DeployInput = {
    session: string;
    bytecode?: `0x${string}`;
    source?: string;
    contractName?: string;
    abi?: ReadonlyArray<Record<string, unknown>>;
    args: unknown[];
    from?: `0x${string}`;
    gasLimit?: string;
    optimize: boolean;
};
//# sourceMappingURL=contractTools.d.ts.map