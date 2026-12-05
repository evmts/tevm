export function rpc(client: import("@tevm/memory-client").MemoryClient, method: string, params?: RpcParams): Promise<unknown>;
export type EngineRequestFn = import("@tevm/memory-client").MemoryClient["transport"]["tevm"]["request"];
/**
 * JSON-encodable positional parameters.
 */
export type RpcParams = NonNullable<Parameters<EngineRequestFn>[0]["params"]>;
//# sourceMappingURL=rpc.d.ts.map