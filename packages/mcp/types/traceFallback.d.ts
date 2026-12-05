export function traceFallback(client: import("@tevm/memory-client").MemoryClient, call: import("./mineCall.js").CallRequest, options: {
    tracer: "callTracer" | "prestateTracer";
    diffMode: boolean;
    params: Record<string, string>;
}): Promise<{
    result: unknown;
    failed: boolean;
    returnData: string | undefined;
}>;
//# sourceMappingURL=traceFallback.d.ts.map