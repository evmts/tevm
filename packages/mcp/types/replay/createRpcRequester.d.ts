export function createRpcRequester(url: string, options?: {
    signal?: AbortSignal;
    fetch?: typeof globalThis.fetch;
    timeoutMs?: number;
}): (method: string, params: unknown[]) => Promise<any>;
//# sourceMappingURL=createRpcRequester.d.ts.map