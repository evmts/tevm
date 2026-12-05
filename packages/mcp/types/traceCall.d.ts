export function traceCall(client: import("@tevm/memory-client").MemoryClient, args: TraceInput): Promise<Record<string, unknown>>;
export type TraceInput = {
    address: `0x${string}`;
    data?: `0x${string}`;
    abi?: ReadonlyArray<unknown>;
    signature?: string;
    functionName?: string;
    args: unknown[];
    from?: `0x${string}`;
    value?: string;
    gasLimit?: string;
    maxSteps: number;
    tracer: "structLogger" | "callTracer" | "prestateTracer";
    diffMode: boolean;
};
export type RpcCallParams = {
    to: `0x${string}`;
    data: `0x${string}`;
    from?: `0x${string}`;
    value?: `0x${string}`;
    gas?: `0x${string}`;
};
//# sourceMappingURL=traceCall.d.ts.map